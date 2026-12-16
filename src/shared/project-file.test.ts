import { describe, expect, it } from "vitest";
import { PROJECT_SCHEMA_VERSION, type Project } from "./model";
import {
    hasCollectedData,
    parseProjectFile,
    serializeProject
} from "./project-file";
import {
    addCustomColumn,
    addRow,
    addSupplier,
    createProject,
    createRow
} from "./project-ops";

function sampleProject() {
    const { project, column } = addCustomColumn(
        addSupplier(createProject(), "mouser"),
        "Conrad",
        "text"
    );
    return addRow(
        project,
        createRow({
            reference: "C1,C2",
            value: "1n",
            qty: 2,
            footprint: "C_0603_1608Metric",
            partNumbers: { mouser: "81-GRT1885C2A102JA2D" },
            custom: { [column.id]: "C1588" }
        })
    );
}

function fileWith(changes: Record<string, unknown>): string {
    return JSON.stringify({ ...sampleProject(), ...changes });
}

describe("project file", () => {
    it("round-trips a project", () => {
        const project = sampleProject();
        expect(parseProjectFile(serializeProject(project))).toEqual(project);
    });

    it("keeps decimal quantities", () => {
        const project = sampleProject();
        const tape = {
            ...project,
            rows: project.rows.map(row => ({ ...row, qty: 0.004 }))
        };
        expect(parseProjectFile(serializeProject(tape)).rows[0]?.qty).toBe(
            0.004
        );
    });

    it("keeps when Unify changed a BOM from KiCad (#96)", () => {
        const project: Project = {
            ...createProject(),
            source: { kind: "kicad", unifiedAt: "2026-12-16T10:00:00.000Z" }
        };
        expect(
            parseProjectFile(serializeProject(project)).source.unifiedAt
        ).toBe("2026-12-16T10:00:00.000Z");
    });

    it("keeps KiCad's values for syncing", () => {
        const project = {
            ...sampleProject(),
            source: {
                kind: "kicad" as const,
                path: "/p/board.kicad_pro",
                kicadValues: { C1: { value: "1n", "pn:mouser": "81-X" } }
            }
        };
        expect(parseProjectFile(serializeProject(project))).toEqual(project);
    });

    it("rejects text that isn't JSON", () => {
        expect(() => parseProjectFile("Reference,Value")).toThrow(/isn't JSON/);
    });

    it("rejects JSON without a format version", () => {
        expect(() => parseProjectFile('{"rows": []}')).toThrow(
            /not an EEZ BOM checker project/
        );
    });

    it("rejects files from a newer app version", () => {
        const text = fileWith({ schemaVersion: PROJECT_SCHEMA_VERSION + 1 });
        expect(() => parseProjectFile(text)).toThrow(/newer version/);
    });

    it("reports invalid content", () => {
        const project = sampleProject();
        const text = fileWith({
            rows: [{ ...project.rows[0], qty: -3 }]
        });
        expect(() => parseProjectFile(text)).toThrow(/damaged[\s\S]*qty/);
    });

    it("rejects unknown suppliers", () => {
        expect(() =>
            parseProjectFile(fileWith({ suppliers: ["newark"] }))
        ).toThrow(/damaged/);
    });

    it("rejects duplicate row ids", () => {
        const row = sampleProject().rows[0];
        expect(() => parseProjectFile(fileWith({ rows: [row, row] }))).toThrow(
            /unique/
        );
    });
});

describe("older project files", () => {
    it("opens a version 1 file (before collected data)", () => {
        const version1 = JSON.stringify({
            schemaVersion: 1,
            source: { kind: "manual" },
            suppliers: ["mouser"],
            customColumns: [],
            rows: [
                {
                    id: "r1",
                    reference: "C1",
                    value: "1n",
                    qty: 1,
                    footprint: "0603",
                    partNumbers: { mouser: "81-GRT1885C2A102JA2D" },
                    custom: {}
                }
            ]
        });
        const project = parseProjectFile(version1);
        expect(project.schemaVersion).toBe(PROJECT_SCHEMA_VERSION);
        expect(project.collected).toEqual({ results: {}, runs: {} });
        expect(project.buildQuantity).toBe(1);
        expect(project.rows[0]?.partNumbers.mouser).toBe(
            "81-GRT1885C2A102JA2D"
        );
    });

    it("opens a version 2 file (before the build quantity)", () => {
        const version2: Record<string, unknown> = {
            ...sampleProject(),
            schemaVersion: 2
        };
        delete version2.buildQuantity;
        const project = parseProjectFile(JSON.stringify(version2));
        expect(project.schemaVersion).toBe(PROJECT_SCHEMA_VERSION);
        expect(project.buildQuantity).toBe(1);
    });

    it("makes a version 9 file's Farnell column Farnell's part numbers (#101)", () => {
        // Columns of the user's own, as an older version made them.
        const column = (id: string, name: string, type = "text") => ({
            id,
            name,
            type
        });
        const version9 = {
            ...addRow(
                addRow(
                    addSupplier(createProject(), "mouser"),
                    createRow({
                        reference: "D1",
                        partNumbers: { mouser: "512-BAV99" },
                        custom: { f: " 2675152 ", n: "x" }
                    })
                ),
                createRow({ reference: "D2", custom: { f: "" } })
            ),
            customColumns: [column("f", "Farnell"), column("n", "Notes")],
            source: {
                kind: "kicad",
                kicadValues: { D1: { value: "BAV99", "custom:f": "2675152" } }
            },
            schemaVersion: 9
        };
        const project = parseProjectFile(JSON.stringify(version9));
        expect(project.suppliers).toEqual(["mouser", "farnell"]);
        expect(project.customColumns.map(c => c.name)).toEqual(["Notes"]);
        expect(project.rows.map(row => row.partNumbers)).toEqual([
            { mouser: "512-BAV99", farnell: "2675152" },
            {}
        ]);
        expect(project.rows.map(row => row.custom)).toEqual([{ n: "x" }, {}]);
        expect(project.source.kicadValues).toEqual({
            D1: { value: "BAV99", "pn:farnell": "2675152" }
        });

        // A number column, or a BOM with Farnell's column, stays as it is.
        const kept = (project: Project, columns: unknown[]) =>
            parseProjectFile(
                JSON.stringify({
                    ...project,
                    customColumns: columns,
                    schemaVersion: 9
                })
            ).customColumns;
        expect(
            kept(createProject(), [column("f", "Newark", "number")])
        ).toHaveLength(1);
        expect(
            kept(addSupplier(createProject(), "farnell"), [
                column("f", "element14")
            ])
        ).toHaveLength(1);
    });

    it("keeps approved alternatives (#97)", () => {
        const project: Project = {
            ...addRow(
                createProject(),
                createRow({ value: "LM358", alternatives: ["LM358B", "TS358"] })
            ),
            alternativesColumn: true
        };
        expect(parseProjectFile(serializeProject(project))).toEqual(project);
        expect(() =>
            parseProjectFile(
                serializeProject({
                    ...project,
                    rows: [{ ...project.rows[0]!, alternatives: [] }]
                })
            )
        ).toThrow(/damaged/);
    });

    it("makes a version 9 file's Alternative1, Alternative2… columns alternatives (#97)", () => {
        const version9 = {
            ...addRow(
                addRow(
                    createProject(),
                    createRow({
                        reference: "U1",
                        value: "LM358",
                        custom: { a2: "TS358", a1: "LM358B", n: "x" }
                    })
                ),
                createRow({ reference: "U2", value: "NE555", custom: {} })
            ),
            customColumns: [
                { id: "a2", name: "Alternative2", type: "text" },
                { id: "n", name: "Notes", type: "text" },
                { id: "a1", name: "Alternative1", type: "text" }
            ],
            source: {
                kind: "kicad",
                kicadValues: {
                    U1: {
                        value: "LM358",
                        "custom:a1": "LM358B",
                        "custom:a2": "TS358"
                    },
                    U2: { value: "NE555", "custom:a1": "", "custom:a2": "" }
                }
            },
            schemaVersion: 9
        };
        const project = parseProjectFile(JSON.stringify(version9));
        expect(project.alternativesColumn).toBe(true);
        expect(project.customColumns.map(c => c.name)).toEqual(["Notes"]);
        expect(project.rows.map(row => row.alternatives)).toEqual([
            ["LM358B", "TS358"],
            undefined
        ]);
        expect(project.rows[0]?.custom).toEqual({ n: "x" });
        expect(project.source.kicadValues).toEqual({
            U1: { value: "LM358", alternatives: "LM358B, TS358" },
            U2: { value: "NE555", alternatives: "" }
        });
    });

    it("rejects a build quantity below 1", () => {
        expect(() => parseProjectFile(fileWith({ buildQuantity: 0 }))).toThrow(
            /damaged/
        );
    });
});

describe("collected data", () => {
    const withCollected = () => ({
        ...sampleProject(),
        collected: {
            results: {
                mouser: {
                    "81-GRT1885C2A102JA2D": {
                        status: "found" as const,
                        runId: "run-1",
                        fetchedAt: "2026-10-26T10:00:00Z",
                        matchedBy: "supplierPartNumber" as const,
                        offer: {
                            supplierPartNumber: "81-GRT1885C2A102JA2D",
                            manufacturer: "Murata",
                            manufacturerPartNumber: "GRT1885C2A102JA02D",
                            description: "MLCC 1nF",
                            stockQty: 12000,
                            moq: 1,
                            orderMultiple: 1,
                            priceBreaks: [{ qty: 1, unitPrice: 0.1 }],
                            priceKind: "unknown" as const,
                            currency: "EUR",
                            lifecycle: "active" as const,
                            lifecycleRaw: null,
                            rohs: "RoHS Compliant"
                        }
                    },
                    "X-1": {
                        status: "notFound" as const,
                        runId: "run-1",
                        fetchedAt: "2026-10-26T10:00:00Z"
                    }
                }
            },
            runs: {
                mouser: {
                    id: "run-1",
                    startedAt: "2026-10-26T10:00:00Z",
                    endedAt: "2026-10-26T10:00:05Z",
                    state: "complete" as const
                }
            }
        }
    });

    it("isn't written to the file", () => {
        const project = withCollected();
        const text = serializeProject(project);
        expect(text).not.toContain("collected");
        expect(text).not.toContain("Murata");
        expect(parseProjectFile(text)).toEqual({
            ...project,
            collected: { results: {}, runs: {} }
        });
    });

    it("is read from a version 5 file, to be moved out", () => {
        const project = withCollected();
        const version5 = JSON.stringify({ ...project, schemaVersion: 5 });
        expect(parseProjectFile(version5)).toEqual(project);
    });

    it("is read from a version 6 file", () => {
        const project = withCollected();
        const version6 = JSON.stringify({
            ...project,
            schemaVersion: 6,
            collected: undefined
        });
        expect(parseProjectFile(version6)).toEqual({
            ...project,
            collected: { results: {}, runs: {} }
        });
    });

    it("tells whether there is any", () => {
        expect(hasCollectedData(withCollected().collected)).toBe(true);
        expect(hasCollectedData({ results: {}, runs: {} })).toBe(false);
        expect(hasCollectedData({ results: { mouser: {} }, runs: {} })).toBe(
            false
        );
    });
});
