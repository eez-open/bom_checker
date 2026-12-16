import { mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import {
    SUPPLIER_DATA_FOLDER,
    readSupplierData
} from "../src/main/project/supplier-data";
import type { Project } from "../src/shared/model";
import { createHistoryProject } from "../src/shared/parts-history";
import { parseProjectFile, serializeProject } from "../src/shared/project-file";
import { addRow, createProject, createRow } from "../src/shared/project-ops";
import { startFakeSuppliers } from "./fake-suppliers";
import {
    answerMessageBox,
    answerOpenDialog,
    closeApp,
    launchApp,
    setUpCredentials
} from "./helpers";

function bom(
    reference: string,
    qty: number,
    digikey: string,
    source: Project["source"] = { kind: "manual" }
): string {
    const project = addRow(
        { ...createProject(), source, suppliers: ["digikey"] },
        createRow({
            reference,
            value: "100k",
            footprint: "R_0805",
            qty,
            partNumbers: { digikey }
        })
    );
    return serializeProject(project);
}

async function readBom(path: string): Promise<Project> {
    return parseProjectFile(await readFile(path, "utf8"));
}

/** psu and mcu, with the same resistor under different part numbers, in
 *  a list with an empty history. */
async function writeList() {
    const folder = await mkdtemp(join(tmpdir(), "eez-unify-"));
    const files = {
        folder,
        psu: join(folder, "psu.eezbom"),
        mcu: join(folder, "mcu.eezbom"),
        history: join(folder, "device history.eezbom"),
        list: join(folder, "device.eezbom-list")
    };
    // psu comes from a KiCad project.
    await writeFile(
        files.psu,
        bom("R1, R2", 2, "FAKE-PLENTY-ND", {
            kind: "kicad",
            path: "psu.kicad_pro",
            variant: "Default"
        })
    );
    await writeFile(files.mcu, bom("R7", 3, "RMCF0805FT100KCT-ND"));
    await writeFile(files.history, serializeProject(createHistoryProject()));
    await writeFile(
        files.list,
        // A list saved before 0.10.0 (format 1).
        JSON.stringify({
            schemaVersion: 1,
            boms: ["psu.eezbom", "mcu.eezbom"],
            history: "device history.eezbom"
        })
    );
    return files;
}

test("gives the BOMs the data collected in Combined", async () => {
    const { list } = await writeList();
    const fake = await startFakeSuppliers();
    const { app, page } = await launchApp({
        env: { EEZ_BOM_CHECKER_API_URLS: JSON.stringify(fake.urls) }
    });
    try {
        await setUpCredentials(page);
        await answerOpenDialog(app, list);
        await page.getByRole("button", { name: "Open BOM…" }).click();
        const pane = page.getByRole("navigation", { name: "BOM list" });
        const psuItem = pane.getByRole("button", { name: /^psu/ });
        await pane.getByRole("button", { name: "Combined" }).click();
        await expect(psuItem.getByLabel("unsaved")).toHaveCount(0);

        await page.getByRole("button", { name: "Collect…" }).click();
        const collect = page.getByRole("dialog", {
            name: "Collect supplier data"
        });
        await collect.getByRole("button", { name: "Start" }).click();
        await expect(
            collect.getByRole("region", { name: "DigiKey summary" })
        ).toBeVisible();
        await collect.getByRole("button", { name: "Close" }).click();

        await expect(psuItem.getByLabel("unsaved")).toBeVisible();
        await psuItem.click();
        await expect(
            page.locator(
                '.ag-row[row-index="0"] .ag-cell[col-id="data:digikey:availability"]'
            )
        ).toHaveText("In stock");
    } finally {
        await closeApp(app);
        await fake.close();
    }
});

test("unifies part numbers across the BOMs of a list", async () => {
    const { folder, psu, mcu, history, list } = await writeList();

    const fake = await startFakeSuppliers();
    const { app, page, userData } = await launchApp({
        env: { EEZ_BOM_CHECKER_API_URLS: JSON.stringify(fake.urls) }
    });
    try {
        await setUpCredentials(page);
        await answerOpenDialog(app, list);
        await page.getByRole("button", { name: "Open BOM…" }).click();
        const pane = page.getByRole("navigation", { name: "BOM list" });
        await pane.getByRole("button", { name: "Unify part numbers…" }).click();

        const unify = page.getByRole("dialog", { name: "Unify part numbers" });
        await expect(unify).toContainText(
            "1 component has different part numbers or Values"
        );
        const group = unify.getByRole("region", { name: "100k · R_0805" });
        await expect(group).toContainText("5 pcs in 2 rows");
        // One line per BOM (#95).
        await expect(
            group.getByRole("list", { name: "Used in" }).getByRole("listitem")
        ).toHaveText(["psu R1, R2", "mcu R7"]);
        const plenty = group.getByRole("radio", { name: "FAKE-PLENTY-ND" });
        const cutTape = group.getByRole("radio", {
            name: "RMCF0805FT100KCT-ND"
        });
        // Without data, the first of the most used is suggested.
        await expect(plenty).toBeChecked();
        await expect(group.getByText("Not collected")).toHaveCount(2);

        // Collect the part numbers offered, for 5 pieces.
        await unify.getByRole("button", { name: "Collect…" }).click();
        const collect = page.getByRole("dialog", {
            name: "Collect supplier data"
        });
        await collect.getByRole("button", { name: "Start" }).click();
        await expect(
            collect.getByRole("region", { name: "DigiKey summary" })
        ).toBeVisible();
        await collect.getByRole("button", { name: "Close" }).click();
        const cutTapeRow = group.getByRole("row", {
            name: /RMCF0805FT100KCT-ND/
        });
        await expect(cutTapeRow).toContainText("Best price");
        await expect(cutTapeRow.getByRole("cell").nth(6)).toHaveText("0.40");

        await unify.getByRole("button", { name: "Choose suggestions" }).click();
        await expect(cutTape).toBeChecked();
        await expect(unify).toContainText("1 row in 1 BOM will change");
        // A new Value for every row of the component.
        await group
            .getByRole("textbox", { name: "Other Value of 100k · R_0805" })
            .fill("100k 1%");
        await expect(unify).toContainText("2 rows in 2 BOMs will change");

        await answerMessageBox(app, 0); // "Apply"
        await unify.getByRole("button", { name: "Apply…" }).click();
        await expect(unify.getByRole("status")).toHaveText(
            "Changed 2 rows in 2 BOMs and saved them."
        );
        await unify.getByRole("button", { name: "Close" }).click();

        // psu has the cut tape now, with its data kept on the computer, not
        // in the file; a copy from before is in the backup folder.
        const saved = await readBom(psu);
        expect(saved.rows[0]?.partNumbers.digikey).toBe("RMCF0805FT100KCT-ND");
        expect(saved.rows[0]?.value).toBe("100k 1%");
        expect((await readBom(mcu)).rows[0]?.value).toBe("100k 1%");
        // psu, from KiCad, says so until KiCad has the changes (#96).
        expect(saved.source.unifiedAt).toEqual(expect.any(String));
        expect((await readBom(mcu)).source.unifiedAt).toBeUndefined();
        expect(await readFile(psu, "utf8")).not.toContain("collected");
        const supplierData = await readSupplierData(
            join(userData, SUPPLIER_DATA_FOLDER),
            psu
        );
        expect(
            supplierData.collected.results.digikey?.["RMCF0805FT100KCT-ND"]
                ?.status
        ).toBe("found");
        const backups = await readdir(join(folder, "bom-checker-backups"));
        expect(backups).toHaveLength(1);
        expect(
            (
                await readdir(join(folder, "bom-checker-backups", backups[0]!))
            ).sort()
        ).toEqual(["backup.json", "mcu.eezbom", "psu.eezbom"]);
        const copy = await readBom(
            join(folder, "bom-checker-backups", backups[0]!, "psu.eezbom")
        );
        expect(copy.rows[0]?.partNumbers.digikey).toBe("FAKE-PLENTY-ND");

        // The history got the part number psu uses now.
        expect(
            (await readBom(history)).rows.map(row => row.partNumbers.digikey)
        ).toEqual(["RMCF0805FT100KCT-ND"]);

        // The open BOM shows the change, and Ctrl+Z undoes it.
        const psuItem = pane.getByRole("button", { name: /^psu/ });
        await expect(psuItem).toContainText("Unified");
        await expect(
            pane.getByRole("button", { name: /^mcu/ })
        ).not.toContainText("Unified");
        await psuItem.click();
        const digikey = page.locator(
            '.ag-row[row-index="0"] .ag-cell[col-id="pn:digikey"]'
        );
        await expect(digikey).toHaveText(/RMCF0805FT100KCT-ND/);
        await expect(psuItem.getByLabel("unsaved")).toHaveCount(0);
        await expect(page.locator(".banner.unified")).toContainText(
            "Unify part numbers changed this BOM"
        );
        await page.keyboard.press("Control+Z");
        await expect(page.locator(".banner.unified")).toHaveCount(0);
        await expect(digikey).toHaveText(/FAKE-PLENTY-ND/);
        await expect(
            page.locator('.ag-row[row-index="0"] .ag-cell[col-id="value"]')
        ).toHaveText("100k");
        await expect(psuItem.getByLabel("unsaved")).toBeVisible();
    } finally {
        await closeApp(app);
        await fake.close();
    }
});

test("keeps every supplier's part numbers of a component at once (#94)", async () => {
    const { psu, mcu, list } = await writeList();
    const resistor = (reference: string, digikey: string, mouser: string) =>
        serializeProject(
            addRow(
                { ...createProject(), suppliers: ["digikey", "mouser"] },
                createRow({
                    reference,
                    value: "100k",
                    footprint: "R_0805",
                    qty: 1,
                    partNumbers: { digikey, mouser }
                })
            )
        );
    await writeFile(psu, resistor("R1", "D-1", "M-1"));
    await writeFile(mcu, resistor("R7", "D-2", "M-2"));
    const { app, page } = await launchApp();
    try {
        await answerOpenDialog(app, list);
        await page.getByRole("button", { name: "Open BOM…" }).click();
        const pane = page.getByRole("navigation", { name: "BOM list" });
        await pane.getByRole("button", { name: "Unify part numbers…" }).click();
        const unify = page.getByRole("dialog", { name: "Unify part numbers" });
        const group = unify.getByRole("region", { name: "100k · R_0805" });
        const keepAll = group.getByRole("checkbox", {
            name: "Keep all part numbers as is"
        });
        const keep = group.getByRole("radio", { name: "Keep as is" });
        // A part number is suggested for each supplier.
        await expect(keepAll).not.toBeChecked();
        await expect(unify).toContainText("1 row in 1 BOM will change");

        await keepAll.check();
        await expect(keep).toHaveCount(2);
        await expect(keep.nth(0)).toBeChecked();
        await expect(keep.nth(1)).toBeChecked();
        await expect(unify).toContainText("Nothing to change");
        // Unticked, the suggestions are back.
        await keepAll.uncheck();
        await expect(keep.nth(0)).not.toBeChecked();
        await expect(unify).toContainText("1 row in 1 BOM will change");
        // Choosing one supplier's part number unticks it too.
        await keepAll.check();
        await group.getByRole("radio", { name: "D-1" }).check();
        await expect(keepAll).not.toBeChecked();
    } finally {
        await closeApp(app);
    }
});

test("reports a part number that another component has too (#90)", async () => {
    const { psu, list } = await writeList();
    // 10n has 100n's Mouser part number by mistake.
    const capacitor = (reference: string, value: string, digikey: string) =>
        createRow({
            reference,
            value,
            footprint: "C_0603",
            qty: 1,
            partNumbers: { digikey, mouser: "M-100N" }
        });
    await writeFile(
        psu,
        serializeProject(
            addRow(
                addRow(
                    { ...createProject(), suppliers: ["digikey", "mouser"] },
                    capacitor("C1", "100n", "D-100N")
                ),
                capacitor("C2", "10n", "D-10N")
            )
        )
    );

    const { app, page } = await launchApp();
    try {
        await setUpCredentials(page);
        await answerOpenDialog(app, list);
        await page.getByRole("button", { name: "Open BOM…" }).click();
        const pane = page.getByRole("navigation", { name: "BOM list" });
        await pane.getByRole("button", { name: "Unify part numbers…" }).click();

        const unify = page.getByRole("dialog", { name: "Unify part numbers" });
        await expect(unify).toContainText(
            "2 have a part number that another component has too"
        );
        const c100n = unify.getByRole("region", { name: "100n · C_0603" });
        await expect(c100n).toContainText(
            "Mouser M-100N is also the part number of 10n in psu."
        );
        const c10n = unify.getByRole("region", { name: "10n · C_0603" });
        await expect(c10n).toContainText(
            "Mouser M-100N is also the part number of 100n in psu."
        );
        await expect(c10n.getByRole("row", { name: /M-100N/ })).toContainText(
            "Other component too"
        );
        // Nothing is suggested: the cells are kept.
        await expect(
            c10n.getByRole("radio", { name: "M-100N" })
        ).not.toBeChecked();
        await expect(unify).toContainText("Nothing to change");

        await c10n
            .getByRole("textbox", { name: "Other Mouser part number" })
            .fill("M-10N");
        await expect(unify).toContainText("1 row in 1 BOM will change");
        await answerMessageBox(app, 0); // "Apply"
        await unify.getByRole("button", { name: "Apply…" }).click();
        await expect(unify.getByRole("status")).toHaveText(
            "Changed 1 row in 1 BOM and saved them."
        );
        expect(
            (await readBom(psu)).rows.map(row => row.partNumbers.mouser)
        ).toEqual(["M-100N", "M-10N"]);
    } finally {
        await closeApp(app);
    }
});

test("offers the history's part numbers for selected rows (#52)", async () => {
    const { psu, history, list } = await writeList();
    // The cut tape was used before, e.g. when psu chose another one.
    await writeFile(
        history,
        serializeProject({
            ...addRow(
                { ...createHistoryProject(), suppliers: ["digikey"] },
                createRow({
                    value: "100k",
                    footprint: "R_0805",
                    partNumbers: { digikey: "RMCF0805FT100KCT-ND" }
                })
            )
        })
    );

    const fake = await startFakeSuppliers();
    const { app, page } = await launchApp({
        env: { EEZ_BOM_CHECKER_API_URLS: JSON.stringify(fake.urls) }
    });
    try {
        await setUpCredentials(page);
        await answerOpenDialog(app, list);
        await page.getByRole("button", { name: "Open BOM…" }).click();
        const pane = page.getByRole("navigation", { name: "BOM list" });
        const psuItem = pane.getByRole("button", { name: /^psu/ });
        await expect(psuItem).toHaveAttribute("aria-current", "true");
        await page
            .locator('.ag-row[row-index="0"] .ag-selection-checkbox input')
            .check();
        await pane.getByRole("button", { name: "Check History…" }).click();

        const dialog = page.getByRole("dialog", {
            name: "Part numbers from the history"
        });
        await expect(dialog).toContainText(
            "1 row has other part numbers in the history"
        );
        const group = dialog.getByRole("region", { name: "100k · R_0805" });
        await expect(group).toContainText("2 pcs in 1 row");
        const current = group.getByRole("radio", { name: "FAKE-PLENTY-ND" });
        const before = group.getByRole("radio", {
            name: "RMCF0805FT100KCT-ND"
        });
        // Without data, the row keeps its part number.
        await expect(current).toBeChecked();
        await expect(
            group.getByRole("row", { name: /RMCF0805FT100KCT-ND/ })
        ).toContainText("history");
        await expect(dialog).toContainText("Nothing to change");

        // Their stock and prices, for the row's quantity.
        await dialog.getByRole("button", { name: "Collect…" }).click();
        const collect = page.getByRole("dialog", {
            name: "Collect supplier data"
        });
        await collect.getByRole("button", { name: "Start" }).click();
        await expect(
            collect.getByRole("region", { name: "DigiKey summary" })
        ).toBeVisible();
        await collect.getByRole("button", { name: "Close" }).click();
        await expect(
            group.getByRole("row", { name: /RMCF0805FT100KCT-ND/ })
        ).toContainText("Best price");
        await dialog
            .getByRole("button", { name: "Choose suggestions" })
            .click();
        await expect(before).toBeChecked();
        await expect(dialog).toContainText("1 row in 1 BOM will change");
        await dialog
            .getByRole("button", { name: "Apply", exact: true })
            .click();
        await expect(dialog).toHaveCount(0);

        // The BOM has it, with its data, not saved yet; Ctrl+Z undoes it.
        const digikey = page.locator(
            '.ag-row[row-index="0"] .ag-cell[col-id="pn:digikey"]'
        );
        await expect(digikey).toContainText("RMCF0805FT100KCT-ND");
        await expect(digikey.locator(".pn-badge")).toHaveAttribute(
            "aria-label",
            "Found"
        );
        await expect(psuItem.getByLabel("unsaved")).toBeVisible();
        expect((await readBom(psu)).rows[0]?.partNumbers.digikey).toBe(
            "FAKE-PLENTY-ND"
        );
        await page.keyboard.press("Control+Z");
        await expect(digikey).toContainText("FAKE-PLENTY-ND");
    } finally {
        await closeApp(app);
        await fake.close();
    }
});
