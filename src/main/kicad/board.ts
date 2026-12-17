// Reads the component type of each footprint on a .kicad_pcb (#104): SMD,
// Through hole or Other, as the footprint's Fabrication Attributes in
// KiCad have it. Only the footprints' references and attributes are read.

import {
    componentTypeOf,
    type ComponentType
} from "../../shared/component-type";
import { child, children, parseSExpr } from "./sexpr";

export class BoardError extends Error {
    override name = "BoardError";
}

/** Footprint types by reference. A reference used by several footprints
 *  gets the type of the first. */
export function readComponentTypes(text: string): Map<string, ComponentType> {
    const root = parseSExpr(text);
    if (root[0] !== "kicad_pcb") {
        throw new BoardError("This isn't a KiCad PCB file.");
    }
    const types = new Map<string, ComponentType>();
    for (const footprint of children(root, "footprint")) {
        const reference = children(footprint, "property").find(
            property => property[1] === "Reference"
        )?.[2];
        if (
            typeof reference !== "string" ||
            reference === "" ||
            types.has(reference)
        ) {
            continue;
        }
        const attributes = (child(footprint, "attr") ?? []).filter(
            (item): item is string => typeof item === "string"
        );
        types.set(reference, componentTypeOf(attributes));
    }
    return types;
}
