import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { startFakeSuppliers } from "./fake-suppliers";
import {
    answerOpenDialog,
    cell,
    closeApp,
    launchApp,
    setUpCredentials
} from "./helpers";

const BOM = join(__dirname, "fixtures/alternatives-bom.csv");

test("buys an approved alternative when the Value's part isn't available (#97)", async () => {
    const fake = await startFakeSuppliers();
    const { app, page } = await launchApp({
        env: { EEZ_BOM_CHECKER_API_URLS: JSON.stringify(fake.urls) }
    });
    try {
        await setUpCredentials(page);

        // Alternative1, Alternative2… become one column.
        await answerOpenDialog(app, BOM);
        await page.getByRole("button", { name: "Import CSV…" }).click();
        const dialog = page.getByRole("dialog", {
            name: "Import alternatives-bom.csv"
        });
        for (const header of ["Alternative1", "Alternative2"]) {
            await expect(
                dialog.getByLabel(`Import "${header}" as`)
            ).toHaveValue("alternatives");
        }
        await dialog.getByRole("button", { name: "Import" }).click();
        await expect(dialog).toBeHidden();
        await expect(cell(page, 0, "alternatives")).toHaveText(
            "TPS54331DDA, LM2596"
        );
        await expect(cell(page, 1, "alternatives")).toHaveText("");

        // The alternatives are looked up too.
        await page.getByRole("button", { name: "Collect…" }).click();
        const collect = page.getByRole("dialog", {
            name: "Collect supplier data"
        });
        await expect(collect).toContainText("with 2 approved alternatives");
        await collect.getByRole("button", { name: "Start" }).click();
        await expect(
            collect.getByRole("region", { name: "Mouser summary" })
        ).toContainText("Requested 4 · found 2 · not found 2");
        await collect.getByRole("button", { name: "Close" }).click();

        // U1's own part isn't found: its alternative is bought, and its
        // Value stays as it was.
        await expect(cell(page, 0, "value")).toHaveText("TPS54331");
        await expect(cell(page, 0, "best:supplier")).toHaveText("Mouser");
        await expect(cell(page, 0, "best:alternative")).toHaveText(
            "TPS54331DDA"
        );
        await expect(cell(page, 0, "best:totalPrice")).toHaveText("2.10");
        // C1's own part is in stock.
        await expect(cell(page, 1, "best:supplier")).toHaveText("Mouser");
        await expect(cell(page, 1, "best:alternative")).toHaveText("");
    } finally {
        await closeApp(app);
        await fake.close();
    }
});
