import { describe, expect, it } from "vitest";
import {
    componentTypeColumn,
    componentTypeOf,
    hasComponentType
} from "./component-type";
import { matchesRowView } from "./pricing";
import { addCustomColumn, createProject, createRow } from "./project-ops";

describe("component type (#104)", () => {
    it("reads KiCad's footprint attributes", () => {
        expect(componentTypeOf(["smd"])).toBe("SMD");
        expect(componentTypeOf(["through_hole", "exclude_from_bom"])).toBe(
            "Through hole"
        );
        expect(componentTypeOf(["board_only"])).toBe("Other");
        expect(componentTypeOf([])).toBe("Other");
    });

    it("filters the rows by the Component type column", () => {
        const { project, column } = addCustomColumn(
            createProject(),
            "component type",
            "text"
        );
        expect(componentTypeColumn(project)).toBe(column);
        const row = (type: string) =>
            createRow({ reference: "R1", custom: { [column.id]: type } });
        const shown = (type: string, view: string) =>
            matchesRowView(row(type), project, [], view);

        expect(shown("SMD", "type:SMD")).toBe(true);
        expect(shown("SMD", "type:Through hole")).toBe(false);
        expect(shown("SMD, Through hole", "type:Through hole")).toBe(true);
        expect(shown("", "type:Other")).toBe(false);
        expect(
            hasComponentType(row("through hole"), column, "Through hole")
        ).toBe(true);
        // Without the column, no row is of a type.
        expect(
            matchesRowView(row("SMD"), createProject(), [], "type:SMD")
        ).toBe(false);
    });
});
