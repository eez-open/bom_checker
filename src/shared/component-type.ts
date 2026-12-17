// Component type (#104): whether a part is SMD, through hole or other, as
// its footprint on the KiCad PCB says (Fabrication Attributes). Import
// KiCad… and Sync KiCad… can put it in a text column of the BOM named
// "Component type", and the Rows filter can show the rows of one type.

import type { BomRow, CustomColumn, Project } from "./model";

/** The column's name, in KiCad's BOM table and in the BOM. */
export const COMPONENT_TYPE_HEADER = "Component type";

/** KiCad's footprint types; Other is a footprint that is neither, which
 *  KiCad calls Unspecified. */
export const COMPONENT_TYPES = ["SMD", "Through hole", "Other"] as const;
export type ComponentType = (typeof COMPONENT_TYPES)[number];

/** The type of a footprint from the flags of its `(attr …)`. */
export function componentTypeOf(attributes: readonly string[]): ComponentType {
    return attributes.includes("smd")
        ? "SMD"
        : attributes.includes("through_hole")
          ? "Through hole"
          : "Other";
}

/** The BOM's Component type column: a column named so, case ignored. */
export function componentTypeColumn(
    project: Project
): CustomColumn | undefined {
    const name = COMPONENT_TYPE_HEADER.toLowerCase();
    return project.customColumns.find(
        column => column.name.trim().toLowerCase() === name
    );
}

/** Whether the row has parts of `type`. A row of parts of several types,
 *  e.g. "SMD, Through hole", has each of them. */
export function hasComponentType(
    row: BomRow,
    column: CustomColumn,
    type: string
): boolean {
    const wanted = type.toLowerCase();
    return String(row.custom[column.id] ?? "")
        .split(",")
        .some(value => value.trim().toLowerCase() === wanted);
}

/** The Rows filter's value for a type. */
export function componentTypeView(type: ComponentType): string {
    return `type:${type}`;
}
