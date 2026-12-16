import { describe, expect, it } from "vitest";
import {
    alternativeFieldNumber,
    formatAlternatives,
    isAlternativesHeader,
    parseAlternatives,
    samePart
} from "./alternatives";
import {
    addAlternativesColumn,
    addRow,
    createProject,
    createRow,
    removeAlternativesColumn,
    setCell,
    validateColumnName
} from "./project-ops";

describe("approved alternatives (#97)", () => {
    it("reads a cell's alternatives", () => {
        expect(parseAlternatives(" ALT-1, alt-2;ALT-3\nalt-1 , - ,")).toEqual([
            "ALT-1",
            "alt-2",
            "ALT-3"
        ]);
        expect(formatAlternatives(["A", "B"])).toBe("A, B");
        expect(formatAlternatives(undefined)).toBe("");
    });

    it("knows KiCad's fields and CSV headers of alternatives", () => {
        expect(alternativeFieldNumber("Alternative1")).toBe(1);
        expect(alternativeFieldNumber("alternative 12")).toBe(12);
        expect(alternativeFieldNumber("Alternatives")).toBeNull();
        expect(alternativeFieldNumber("Alternative part")).toBeNull();
        expect(isAlternativesHeader("Alternatives")).toBe(true);
        expect(isAlternativesHeader("Alternative2")).toBe(true);
        expect(isAlternativesHeader("Alternate")).toBe(false);
    });

    it("tells the same part in other forms", () => {
        expect(samePart("22-01-3037", "0022013037")).toBe(true);
        expect(samePart("bav99", "BAV99")).toBe(true);
        expect(samePart("BAV99", "BAV99W")).toBe(false);
        expect(samePart("", "-")).toBe(false);
    });

    it("are edited in their column, which the Value never changes", () => {
        const project = addRow(
            addAlternativesColumn(createProject()),
            createRow({ value: "MPN-A" })
        );
        const rowId = project.rows[0]!.id;
        const edited = setCell(
            project,
            rowId,
            { kind: "alternatives" },
            "ALT-1; ALT-2"
        );
        expect(edited.rows[0]).toMatchObject({
            value: "MPN-A",
            alternatives: ["ALT-1", "ALT-2"]
        });
        expect(
            setCell(edited, rowId, { kind: "alternatives" }, "ALT-1, ALT-2")
        ).toBe(edited);
        expect(
            setCell(edited, rowId, { kind: "alternatives" }, " ").rows[0]
        ).not.toHaveProperty("alternatives");
        // Not without the column.
        expect(
            setCell(
                removeAlternativesColumn(edited),
                rowId,
                { kind: "alternatives" },
                "X"
            ).rows[0]
        ).not.toHaveProperty("alternatives");
        expect(removeAlternativesColumn(edited)).not.toHaveProperty(
            "alternativesColumn"
        );
    });

    it("reserve their column names", () => {
        const project = createProject();
        expect(validateColumnName(project, "alternatives")).toMatch(/built-in/);
        expect(validateColumnName(project, "Alternative1")).toMatch(
            /Alternatives column/
        );
    });
});
