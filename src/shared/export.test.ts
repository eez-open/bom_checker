import { describe, expect, it } from "vitest";
import { formatDateTime } from "./collection";
import {
    apiDataInExport,
    buildBomSheet,
    buildInfoSheet,
    builtInPresets,
    type ExportSelection
} from "./export";
import type { LookupResult, Project, SupplierOffer } from "./model";
import {
    addCustomColumn,
    addRow,
    createProject,
    createRow
} from "./project-ops";
import { numbersFor } from "./numbers";

const NUMBERS = numbersFor("en-US");
const AT = "2026-10-26T10:00:00Z";

function found(fields: Partial<SupplierOffer>): LookupResult {
    return {
        status: "found",
        matchedBy: "supplierPartNumber",
        runId: "r1",
        fetchedAt: AT,
        offer: {
            supplierPartNumber: "X",
            manufacturer: "Yageo",
            manufacturerPartNumber: "X",
            description: "",
            stockQty: 1000,
            moq: 1,
            orderMultiple: 1,
            priceBreaks: [{ qty: 1, unitPrice: 1 }],
            priceKind: "list",
            currency: "EUR",
            lifecycle: "active",
            lifecycleRaw: null,
            rohs: "RoHS Compliant",
            ...fields
        }
    };
}

/** The scope's example (C1) plus a Mouser-only row and a row nobody has. */
function sampleProject(): Project {
    const added = addCustomColumn(createProject(), "Notes", "text");
    let project = added.project;
    project = addRow(
        project,
        createRow({
            reference: "C1",
            value: "100n",
            qty: 20,
            partNumbers: { digikey: "DK-1", mouser: "M-1" },
            custom: { [added.column.id]: "check" }
        })
    );
    project = addRow(
        project,
        createRow({
            reference: "U1",
            value: "TPS",
            qty: 3,
            partNumbers: { mouser: "M-2" }
        })
    );
    project = addRow(
        project,
        createRow({
            reference: "J1",
            value: "Conn",
            qty: 1,
            partNumbers: { mouser: "M-3" }
        })
    );
    return {
        ...project,
        suppliers: ["digikey", "mouser"],
        collected: {
            results: {
                digikey: {
                    "DK-1": found({ priceBreaks: [{ qty: 1, unitPrice: 1.2 }] })
                },
                mouser: {
                    "M-1": found({
                        stockQty: 10,
                        priceBreaks: [{ qty: 1, unitPrice: 1 }]
                    }),
                    "M-2": found({
                        moq: 10,
                        priceBreaks: [{ qty: 1, unitPrice: 2.1 }]
                    }),
                    "M-3": { status: "notFound", runId: "r1", fetchedAt: AT }
                }
            },
            runs: {
                mouser: {
                    id: "r1",
                    startedAt: AT,
                    endedAt: AT,
                    state: "complete"
                }
            }
        }
    };
}

const PREFERENCE = ["digikey", "mouser", "tme"] as const;

function preset(project: Project, name: string): ExportSelection {
    const found = builtInPresets(project).find(p => p.name === name);
    if (!found) {
        throw new Error(`no preset ${name}`);
    }
    return found.selection;
}

describe("export", () => {
    it("offers presets for the BOM's suppliers", () => {
        expect(builtInPresets(sampleProject()).map(p => p.name)).toEqual([
            "All data",
            "Basic data only",
            "All DigiKey data",
            "Best price from DigiKey",
            "All Mouser data",
            "Best price from Mouser",
            "Not available anywhere"
        ]);
    });

    it("says which suppliers' API data is exported (#44)", () => {
        const project = sampleProject();
        const data = (name: string) =>
            apiDataInExport(project, preset(project, name));
        expect(data("All data")).toEqual(["digikey", "mouser"]);
        expect(data("Basic data only")).toEqual([]);
        expect(data("All Mouser data")).toEqual(["mouser"]);
        // The best price comes from every supplier's prices.
        expect(data("Best price from Mouser")).toEqual(["digikey", "mouser"]);
        // Nothing collected, nothing to warn about.
        expect(
            apiDataInExport(
                { ...project, collected: { results: {}, runs: {} } },
                preset(project, "All data")
            )
        ).toEqual([]);
    });

    it("exports basic data only: the base columns and part numbers", () => {
        const project = sampleProject();
        const sheet = buildBomSheet(
            project,
            PREFERENCE,
            preset(project, "Basic data only"),
            NUMBERS
        );
        expect(sheet.rows[0]).toEqual([
            "Row",
            "Reference",
            "Value",
            "Qty",
            "Footprint",
            "DigiKey",
            "Mouser"
        ]);
        expect(sheet.rows).toHaveLength(project.rows.length + 1);
    });

    it("writes - for an Arrow source that hasn't the part, in basic data (#73)", () => {
        // Collect put the part number in both Arrow columns; only Europe
        // has the part. A part number another supplier doesn't find stays.
        const pn = "CL10C470JB8NNNC";
        const base = addRow(
            createProject(),
            createRow({
                reference: "C1",
                partNumbers: {
                    mouser: "M-9",
                    "arrow-europe": pn,
                    "arrow-acna": pn,
                    "arrow-asia": pn
                }
            })
        );
        const project: Project = {
            ...base,
            suppliers: ["mouser", "arrow-europe", "arrow-acna", "arrow-asia"],
            collected: {
                results: {
                    mouser: {
                        "M-9": { status: "notFound", runId: "r", fetchedAt: AT }
                    },
                    "arrow-europe": { [pn]: found({}) },
                    "arrow-acna": {
                        [pn]: { status: "notFound", runId: "r", fetchedAt: AT }
                    }
                    // Asia wasn't collected.
                },
                runs: {}
            }
        };
        const cells = (selection: ExportSelection) => {
            const [headers, row] = buildBomSheet(
                project,
                PREFERENCE,
                selection,
                NUMBERS
            ).rows;
            return [
                "Mouser",
                "Arrow (EUROPE)",
                "Arrow (ACNA)",
                "Arrow (ASIA)"
            ].map(header => row![headers!.indexOf(header)]);
        };
        expect(cells(preset(project, "Basic data only"))).toEqual([
            "M-9",
            pn,
            "-",
            pn
        ]);
        // With the data, Availability says it isn't found.
        expect(cells(preset(project, "All data"))).toEqual(["M-9", pn, pn, pn]);
    });

    it("writes all data with the scope's column names and numbers as numbers", () => {
        const project = sampleProject();
        const sheet = buildBomSheet(
            project,
            PREFERENCE,
            preset(project, "All data"),
            NUMBERS
        );
        const [headers, c1] = sheet.rows;
        expect(headers).toEqual([
            "Row",
            "Reference",
            "Value",
            "Qty",
            "Footprint",
            "DigiKey",
            "DigiKey_Manufacturer",
            "DigiKey_Stock Qty",
            "DigiKey_MOQ",
            "DigiKey_Order Qty",
            "DigiKey_Unit price",
            "DigiKey_Total price",
            "DigiKey_Availability",
            "DigiKey_Status",
            "DigiKey_RoHS",
            "Mouser",
            "Mouser_Manufacturer",
            "Mouser_Stock Qty",
            "Mouser_MOQ",
            "Mouser_Order Qty",
            "Mouser_Unit price",
            "Mouser_Total price",
            "Mouser_Availability",
            "Mouser_Status",
            "Mouser_RoHS",
            "Best_Supplier",
            "Best_Order Qty",
            "Best_Unit price",
            "Best_Total price",
            "Notes"
        ]);
        expect(c1).toEqual([
            1,
            "C1",
            "100n",
            20,
            "",
            "DK-1",
            "Yageo",
            1000,
            1,
            20,
            1.2,
            24,
            "In stock",
            "Active",
            "RoHS Compliant",
            "M-1",
            "Yageo",
            10,
            1,
            20,
            1,
            20,
            "Partial: 10",
            "Active",
            "RoHS Compliant",
            "DigiKey",
            20,
            1.2,
            24,
            "check"
        ]);
        expect(sheet.rows).toHaveLength(4);
        expect(sheet.numberFormats[headers!.indexOf("Mouser_Unit price")]).toBe(
            "0.0000"
        );
    });

    it("exports the rows where a supplier has the best price", () => {
        const project = sampleProject();
        const sheet = buildBomSheet(
            project,
            PREFERENCE,
            preset(project, "Best price from Mouser"),
            NUMBERS
        );
        expect(sheet.rows[0]).toContain("Best_Supplier");
        expect(sheet.rows[0]).not.toContain("DigiKey");
        // U1 only: C1 goes to DigiKey (Mouser lacks stock), J1 isn't found.
        expect(sheet.rows.slice(1).map(row => row[1])).toEqual(["U1"]);
        expect(sheet.rows[1]!.at(-1)).toBeCloseTo(21); // MOQ 10 × 2.10
    });

    it("exports the best price of what's in stock when no supplier has enough (#74)", () => {
        // 100 units: C1 needs 2000; DigiKey has 1000, Mouser 10.
        const project = { ...sampleProject(), buildQuantity: 100 };
        const sheet = buildBomSheet(
            project,
            PREFERENCE,
            preset(project, "Best price from DigiKey"),
            NUMBERS
        );
        const [headers, c1] = sheet.rows;
        expect(sheet.rows).toHaveLength(2);
        const cell = (header: string) => c1![headers!.indexOf(header)];
        expect(cell("Reference")).toBe("C1");
        expect(cell("Best_Supplier")).toBe("DigiKey (Partial: 1,000)");
        expect(cell("Best_Order Qty")).toBe(1000);
        expect(cell("Best_Total price")).toBeCloseTo(1200);
        // It isn't available in full anywhere either.
        const missing = buildBomSheet(
            project,
            PREFERENCE,
            preset(project, "Not available anywhere"),
            NUMBERS
        );
        expect(missing.rows.slice(1).map(row => row[1])).toEqual(["C1", "J1"]);
    });

    it("adds Total Qty and uses it for orders when building several units", () => {
        const project = { ...sampleProject(), buildQuantity: 3 };
        const [headers, c1] = buildBomSheet(
            project,
            PREFERENCE,
            preset(project, "All data"),
            NUMBERS
        ).rows;
        const qty = headers!.indexOf("Qty");
        expect(headers![qty + 1]).toBe("Total Qty");
        expect(c1![qty + 1]).toBe(Number(c1![qty]) * 3);
        expect(c1![headers!.indexOf("DigiKey_Order Qty")]).toBe(
            Number(c1![qty]) * 3
        );
    });

    it("exports all of one supplier's rows, and the rows nobody can deliver", () => {
        const project = sampleProject();
        const mouser = buildBomSheet(
            project,
            PREFERENCE,
            preset(project, "All Mouser data"),
            NUMBERS
        );
        expect(mouser.rows.slice(1).map(row => row[1])).toEqual([
            "C1",
            "U1",
            "J1"
        ]);
        expect(mouser.rows[3]).toContain("Not found");
        const missing = buildBomSheet(
            project,
            PREFERENCE,
            preset(project, "Not available anywhere"),
            NUMBERS
        );
        expect(missing.rows.slice(1).map(row => row[1])).toEqual(["J1"]);
    });

    it("exports approved alternatives and the one bought (#97)", () => {
        const sample = sampleProject();
        // J1's part isn't found; its alternative is.
        const project: Project = {
            ...sample,
            alternativesColumn: true,
            rows: sample.rows.map(row =>
                row.reference === "J1"
                    ? { ...row, alternatives: ["ALT-3", "ALT-4"] }
                    : row
            ),
            collected: {
                ...sample.collected,
                results: {
                    ...sample.collected.results,
                    mouser: {
                        ...sample.collected.results.mouser,
                        "ALT-3": found({
                            supplierPartNumber: "81-ALT-3",
                            manufacturerPartNumber: "ALT-3",
                            priceBreaks: [{ qty: 1, unitPrice: 0.5 }]
                        })
                    }
                }
            }
        };
        const sheet = buildBomSheet(
            project,
            PREFERENCE,
            preset(project, "All data"),
            NUMBERS
        );
        const headers = sheet.rows[0]!;
        const cell = (reference: string, header: string) =>
            sheet.rows.find(row => row[1] === reference)![
                headers.indexOf(header)
            ];
        expect(headers.slice(0, 4)).toEqual([
            "Row",
            "Reference",
            "Value",
            "Alternatives"
        ]);
        expect(cell("J1", "Value")).toBe("Conn");
        expect(cell("J1", "Alternatives")).toBe("ALT-3, ALT-4");
        expect(cell("J1", "Best_Supplier")).toBe("Mouser");
        expect(cell("J1", "Best_Alternative")).toBe("ALT-3");
        expect(cell("J1", "Best_Part number")).toBe("81-ALT-3");
        expect(cell("J1", "Best_Total price")).toBeCloseTo(0.5);
        // The Value's part: no alternative.
        expect(cell("U1", "Best_Alternative")).toBeNull();
        expect(cell("U1", "Best_Part number")).toBe("X");
    });

    it("describes the export on an Info sheet", () => {
        const project = {
            ...sampleProject(),
            source: {
                kind: "kicad" as const,
                path: "C:\\Work\\Board\\kicad\\Board.kicad_pro"
            }
        };
        const selection = preset(project, "All data");
        const bom = buildBomSheet(project, PREFERENCE, selection, NUMBERS);
        const info = buildInfoSheet(project, bom, {
            documentName: "Board",
            documentPath: "C:\\Work\\Board\\Board.eezbom",
            exportedAt: AT,
            presetName: "All data",
            selection,
            preference: PREFERENCE
        });
        const entries = Object.fromEntries(
            info.rows
                .filter(row => row.length === 2)
                .map(([label, value]) => [String(label), value])
        );
        expect(entries).toMatchObject({
            BOM: "Board",
            // Relative to the BOM: no absolute paths in exports (#34).
            Source: "kicad/Board.kicad_pro",
            Filter: "All data",
            "Exported rows": 3,
            Exported: formatDateTime(AT),
            "Mouser data": `Collected ${formatDateTime(AT)}`,
            "DigiKey data": `Collected ${formatDateTime(AT)}`,
            "Best price total (EUR)": 45
        });
    });
});
