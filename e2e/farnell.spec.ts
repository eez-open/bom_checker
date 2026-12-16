import { expect, test } from "@playwright/test";
import { FAKE_CREDENTIALS, startFakeSuppliers } from "./fake-suppliers";
import {
    cell,
    closeApp,
    fillEditor,
    launchApp,
    setUpCredentials
} from "./helpers";

test("collects from Farnell by order code and manufacturer part number (#101)", async () => {
    const fake = await startFakeSuppliers();
    const { app, page } = await launchApp({
        env: { EEZ_BOM_CHECKER_API_URLS: JSON.stringify(fake.urls) }
    });
    try {
        await setUpCredentials(page);

        await page.getByRole("button", { name: "Settings…" }).click();
        const settings = page.getByRole("dialog", { name: "Settings" });
        await settings.getByRole("tab", { name: "Suppliers" }).click();
        await settings
            .getByLabel("Password", { exact: true })
            .fill("correct horse");
        await settings.getByRole("button", { name: "Unlock" }).click();
        await settings
            .getByRole("button", { name: "Farnell", exact: true })
            .click();
        // Slovenia's store at first, which sells in EUR.
        await expect(settings.getByLabel("Store")).toHaveValue(
            "si.farnell.com"
        );
        await settings
            .getByLabel("API key", { exact: true })
            .fill(FAKE_CREDENTIALS.farnell.apiKey);
        await settings
            .getByRole("button", { name: "Save Farnell settings" })
            .click();
        await expect(settings.getByText("Saved.")).toBeVisible();
        await settings.getByRole("button", { name: "Test connection" }).click();
        await expect(settings.getByRole("status")).toContainText(
            "Found 2675152: MULTICOMP PRO BAV99"
        );
        await settings.getByRole("button", { name: "Close" }).click();

        await page.getByRole("button", { name: "New", exact: true }).click();
        await page.getByRole("button", { name: "Columns…" }).click();
        const columns = page.getByRole("dialog", { name: "Columns" });
        await columns.getByLabel("Farnell").check();
        await columns.getByRole("button", { name: "Close" }).click();
        const rows: [string, string, string, string][] = [
            ["D1, D2", "BAV99", "10", "2675152"],
            ["D3", "1N4148", "20", "1N4148"]
        ];
        for (const [
            index,
            [reference, value, qty, partNumber]
        ] of rows.entries()) {
            await page.getByRole("button", { name: "Add row" }).click();
            await fillEditor(page, "reference", reference);
            await page.keyboard.press("Tab");
            await fillEditor(page, "value", value);
            await page.keyboard.press("Tab");
            await fillEditor(page, "qty", qty);
            await page.keyboard.press("Enter");
            await cell(page, index, "pn:farnell").dblclick();
            await fillEditor(page, "pn:farnell", partNumber);
            await page.keyboard.press("Enter");
        }

        await page.getByRole("button", { name: "Collect…" }).click();
        const collect = page.getByRole("dialog", {
            name: "Collect supplier data"
        });
        await expect(
            collect.getByRole("checkbox", { name: "Farnell" })
        ).toBeChecked();
        await collect.getByRole("button", { name: "Start" }).click();
        await expect(
            collect.getByRole("region", { name: "Farnell summary" })
        ).toContainText("Requested 2 · found 2 · not found 0");
        await collect.getByRole("button", { name: "Close" }).click();

        // An order code, and a manufacturer part number.
        await expect(cell(page, 0, "pn:farnell")).toHaveText("✓2675152");
        await expect(cell(page, 0, "data:farnell:stockQty")).toHaveText(
            "12,040"
        );
        // 10 at 0.0429 EUR.
        await expect(cell(page, 0, "data:farnell:totalPrice")).toHaveText(
            "0.43"
        );
        await expect(cell(page, 1, "pn:farnell")).toHaveText("✓1N4148");
        await expect(cell(page, 1, "data:farnell:stockQty")).toHaveText("300");
        // 20 at 0.021 EUR.
        await expect(cell(page, 1, "data:farnell:totalPrice")).toHaveText(
            "0.42"
        );
    } finally {
        await closeApp(app);
        await fake.close();
    }
});
