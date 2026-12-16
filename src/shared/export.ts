import {
    ALTERNATIVES_HEADER,
    alternativesPolicy,
    formatAlternatives
} from "./alternatives";
import { baseCurrency } from "./currency";
// What an export contains ("BOM checker architecture.md", 11): which
// columns and rows, built from the same calculations as the table. Main
// turns the sheets into an .xlsx, .ods or .csv file.

import { relativeToFile } from "./paths";
import { z } from "zod";
import { formatDateTime, lastCollectedAt } from "./collection";
import { availabilityText, bestSupplierText, statusText } from "./line-text";
import {
    SUPPLIER_IDS,
    type BomRow,
    type Project,
    type SupplierId
} from "./model";
import type { Numbers } from "./numbers";
import { isPartNumberDefined } from "./part-number";
import { suppliersWithData } from "./project-ops";
import {
    bestSupplier,
    manualLine,
    manualPriceBreaks,
    supplierLine,
    type SupplierLine
} from "./pricing";
import { SUPPLIERS, supplierName } from "./suppliers";

export const EXPORT_FORMATS = ["xlsx", "ods", "csv"] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

const supplierId = z.enum(SUPPLIER_IDS);

export const rowFilterSchema = z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("all") }),
    z.object({ kind: z.literal("has-part-number"), supplier: supplierId }),
    z.object({ kind: z.literal("best-is"), supplier: supplierId }),
    z.object({ kind: z.literal("not-available") })
]);

export const exportSelectionSchema = z.object({
    /** Suppliers whose part-number and data columns are included. */
    suppliers: z.array(supplierId),
    /** Only the suppliers' part numbers, without their data (#21).
     *  Optional, so presets saved by older versions still load. */
    partNumbersOnly: z.boolean().optional(),
    /** The columns of the suppliers without an API (#20). */
    manual: z.boolean().optional(),
    /** The Best price columns. */
    best: z.boolean(),
    /** The user's own columns. */
    custom: z.boolean(),
    rows: rowFilterSchema
});

export const exportPresetSchema = z.object({
    name: z.string().min(1).max(100),
    selection: exportSelectionSchema
});

export type RowFilter = z.infer<typeof rowFilterSchema>;
export type ExportSelection = z.infer<typeof exportSelectionSchema>;
export type ExportPreset = z.infer<typeof exportPresetSchema>;

export type ExportCell = string | number | null;

export interface ExportSheet {
    name: string;
    /** The first row holds the headers. */
    rows: ExportCell[][];
    /** Spreadsheet number format per column index, e.g. "0.00". */
    numberFormats: Record<number, string>;
    /** Column widths in characters. */
    widths: number[];
    /** A table: the first row holds the headers, and xlsx and ods files
     *  format it as in the template of #50. */
    table?: boolean;
}

/** Presets for the suppliers in this BOM; the scope's examples are "all
 *  Mouser data" and "where Mouser offers the best price". */
export function builtInPresets(project: Project): ExportPreset[] {
    return [
        {
            name: "All data",
            selection: {
                suppliers: [...project.suppliers],
                manual: true,
                best: true,
                custom: true,
                rows: { kind: "all" }
            }
        },
        {
            name: "Basic data only",
            selection: {
                suppliers: [...project.suppliers],
                manual: true,
                partNumbersOnly: true,
                best: false,
                custom: false,
                rows: { kind: "all" }
            }
        },
        ...project.suppliers.flatMap((supplier): ExportPreset[] => {
            const name = SUPPLIERS[supplier].name;
            return [
                {
                    name: `All ${name} data`,
                    selection: {
                        suppliers: [supplier],
                        best: false,
                        custom: false,
                        rows: { kind: "has-part-number", supplier }
                    }
                },
                {
                    name: `Best price from ${name}`,
                    selection: {
                        suppliers: [supplier],
                        best: true,
                        custom: false,
                        rows: { kind: "best-is", supplier }
                    }
                }
            ];
        }),
        {
            name: "Not available anywhere",
            selection: {
                suppliers: [...project.suppliers],
                best: false,
                custom: false,
                rows: { kind: "not-available" }
            }
        }
    ];
}

/**
 * Suppliers whose API data the export would contain (#44): the data
 * columns of the chosen suppliers, and the Best price columns, which come
 * from every supplier's prices. Their terms don't allow passing it on.
 */
export function apiDataInExport(
    project: Project,
    selection: ExportSelection
): SupplierId[] {
    return suppliersWithData(project).filter(
        supplier =>
            selection.best ||
            (!selection.partNumbersOnly &&
                selection.suppliers.includes(supplier))
    );
}

/** A plain description of a row filter, for the dialog and the Info sheet. */
export function describeRowFilter(filter: RowFilter): string {
    switch (filter.kind) {
        case "all":
            return "All rows";
        case "has-part-number":
            return `Rows with a ${SUPPLIERS[filter.supplier].name} part number`;
        case "best-is":
            return `Rows where ${SUPPLIERS[filter.supplier].name} has the best price`;
        case "not-available":
            return "Rows with part numbers that no supplier has enough stock for";
    }
}

interface Column {
    header: string;
    width: number;
    format?: string;
    value: (row: BomRow, index: number) => ExportCell;
}

const QUANTITY_FORMAT = "0";
/** Qty may be a decimal; "General" shows it as it is. */
const QTY_FORMAT = "General";
const UNIT_PRICE_FORMAT = "0.0000";
const TOTAL_FORMAT = "0.00";

function columns(
    project: Project,
    preference: readonly SupplierId[],
    selection: ExportSelection,
    numbers: Numbers
): Column[] {
    const { collected } = project;
    const { buildQuantity } = project;
    const line = (row: BomRow, supplier: SupplierId) =>
        supplierLine(row, supplier, collected, buildQuantity);
    const best = (row: BomRow) =>
        bestSupplier(
            row,
            collected,
            project.suppliers,
            preference,
            buildQuantity,
            project.manualSuppliers
        );
    const unitPrice = (l: SupplierLine | null): ExportCell => {
        if (!l?.offer || l.unitPrice === null) {
            return null;
        }
        // Prices in another currency are written as text, so they can't be
        // mistaken for the base currency.
        return l.inBaseCurrency
            ? l.unitPrice
            : `${numbers.price(l.unitPrice)} ${l.offer.currency}`;
    };

    const result: Column[] = [
        {
            header: "Row",
            width: 6,
            format: QUANTITY_FORMAT,
            value: (_row, index) => index + 1
        },
        { header: "Reference", width: 30, value: row => row.reference },
        { header: "Value", width: 18, value: row => row.value },
        ...(project.alternativesColumn
            ? [
                  {
                      header: ALTERNATIVES_HEADER,
                      width: 24,
                      value: (row: BomRow) =>
                          formatAlternatives(row.alternatives)
                  }
              ]
            : []),
        {
            header: "Qty",
            width: 6,
            format: QTY_FORMAT,
            value: row => row.qty
        },
        ...(buildQuantity > 1
            ? [
                  {
                      header: "Total Qty",
                      width: 9,
                      format: QTY_FORMAT,
                      value: (row: BomRow) =>
                          Number((row.qty * buildQuantity).toFixed(9))
                  }
              ]
            : []),
        { header: "Footprint", width: 30, value: row => row.footprint }
    ];

    for (const supplier of project.suppliers.filter(s =>
        selection.suppliers.includes(s)
    )) {
        const name = SUPPLIERS[supplier].name;
        // Arrow's inventory sources share part numbers, so Collect puts the
        // same one in all of them; with only part numbers exported, "-"
        // keeps that a source didn't find it (#73).
        const notAtSource = (row: BomRow) =>
            selection.partNumbersOnly === true &&
            SUPPLIERS[supplier].source !== undefined &&
            line(row, supplier)?.result.status === "notFound";
        result.push({
            header: name,
            width: 22,
            value: row =>
                notAtSource(row) ? "-" : (row.partNumbers[supplier] ?? "")
        });
        if (selection.partNumbersOnly) {
            continue;
        }
        result.push(
            {
                header: `${name}_Manufacturer`,
                width: 22,
                value: row => line(row, supplier)?.offer?.manufacturer ?? null
            },
            {
                header: `${name}_Stock Qty`,
                width: 12,
                format: QUANTITY_FORMAT,
                value: row => line(row, supplier)?.offer?.stockQty ?? null
            },
            {
                header: `${name}_MOQ`,
                width: 8,
                format: QUANTITY_FORMAT,
                value: row => line(row, supplier)?.offer?.moq ?? null
            },
            {
                header: `${name}_Order Qty`,
                width: 10,
                format: QUANTITY_FORMAT,
                value: row => line(row, supplier)?.orderQty ?? null
            },
            {
                header: `${name}_Unit price`,
                width: 12,
                format: UNIT_PRICE_FORMAT,
                value: row => unitPrice(line(row, supplier))
            },
            {
                header: `${name}_Total price`,
                width: 12,
                format: TOTAL_FORMAT,
                value: row => line(row, supplier)?.total ?? null
            },
            {
                header: `${name}_Availability`,
                width: 16,
                value: row =>
                    availabilityText(line(row, supplier), numbers) || null
            },
            {
                header: `${name}_Status`,
                width: 16,
                value: row => statusText(line(row, supplier)?.offer) || null
            },
            {
                header: `${name}_RoHS`,
                width: 18,
                value: row => line(row, supplier)?.offer?.rohs ?? null
            }
        );
    }

    if (selection.manual) {
        for (const supplier of project.manualSuppliers) {
            const { id, name } = supplier;
            const typed = (row: BomRow) => row.manual?.[id];
            const manual = (row: BomRow) =>
                manualLine(row, supplier, buildQuantity);
            result.push({
                header: name,
                width: 22,
                value: row => typed(row)?.partNumber ?? ""
            });
            if (selection.partNumbersOnly) {
                continue;
            }
            const used = (field: "priceBreaks" | "oneTime") =>
                project.rows.some(row => typed(row)?.[field] !== undefined);
            result.push({
                header: `${name}_Unit price`,
                width: 12,
                format: UNIT_PRICE_FORMAT,
                // For the order quantity, as for the others.
                value: row => manual(row)?.unitPrice ?? null
            });
            if (used("priceBreaks")) {
                result.push({
                    header: `${name}_Price breaks`,
                    width: 30,
                    value: row =>
                        typed(row)?.priceBreaks
                            ? manualPriceBreaks(typed(row))
                                  .map(
                                      b =>
                                          `${numbers.quantity(b.qty)}+: ${numbers.price(b.unitPrice)}`
                                  )
                                  .join("; ")
                            : null
                });
            }
            result.push(
                {
                    header: `${name}_Stock Qty`,
                    width: 12,
                    format: QTY_FORMAT,
                    value: row => typed(row)?.stock ?? null
                },
                {
                    header: `${name}_MOQ`,
                    width: 8,
                    format: QTY_FORMAT,
                    value: row => typed(row)?.moq ?? null
                }
            );
            if (used("oneTime")) {
                result.push({
                    header: `${name}_One-time`,
                    width: 10,
                    value: row => (typed(row)?.oneTime ? "Yes" : null)
                });
            }
            result.push(
                {
                    header: `${name}_Order Qty`,
                    width: 10,
                    format: QUANTITY_FORMAT,
                    value: row => manual(row)?.orderQty ?? null
                },
                {
                    header: `${name}_Total price`,
                    width: 12,
                    format: TOTAL_FORMAT,
                    value: row => manual(row)?.total ?? null
                },
                {
                    header: `${name}_Availability`,
                    width: 16,
                    value: row => availabilityText(manual(row), numbers) || null
                }
            );
        }
    }

    if (selection.best) {
        result.push(
            {
                header: "Best_Supplier",
                width: 12,
                // "DigiKey (Partial: 44)" when no supplier has enough (#74).
                value: row => {
                    const b = best(row);
                    return b
                        ? bestSupplierText(
                              supplierName(project, b.supplier),
                              b,
                              numbers
                          )
                        : null;
                }
            },
            // What to order where it isn't the Value's part (#97): the
            // alternative, and the supplier's part number for it.
            ...(project.alternativesColumn
                ? [
                      {
                          header: "Best_Alternative",
                          width: 18,
                          value: (row: BomRow) => best(row)?.alternative ?? null
                      },
                      {
                          header: "Best_Part number",
                          width: 22,
                          value: (row: BomRow) =>
                              best(row)?.line.offer.supplierPartNumber || null
                      }
                  ]
                : []),
            {
                header: "Best_Order Qty",
                width: 10,
                format: QUANTITY_FORMAT,
                value: row => best(row)?.line.orderQty ?? null
            },
            {
                header: "Best_Unit price",
                width: 12,
                format: UNIT_PRICE_FORMAT,
                value: row => best(row)?.line.unitPrice ?? null
            },
            {
                header: "Best_Total price",
                width: 12,
                format: TOTAL_FORMAT,
                value: row => best(row)?.line.total ?? null
            }
        );
    }

    if (selection.custom) {
        for (const column of project.customColumns) {
            result.push({
                header: column.name,
                width: 18,
                value: row => row.custom[column.id] ?? null
            });
        }
    }
    return result;
}

function matches(
    project: Project,
    preference: readonly SupplierId[],
    row: BomRow,
    filter: RowFilter
): boolean {
    switch (filter.kind) {
        case "all":
            return true;
        case "has-part-number":
            return isPartNumberDefined(row.partNumbers[filter.supplier]);
        case "best-is":
            return (
                bestSupplier(
                    row,
                    project.collected,
                    project.suppliers,
                    preference,
                    project.buildQuantity,
                    project.manualSuppliers
                )?.supplier === filter.supplier
            );
        case "not-available": {
            // Also rows whose best price is for only part (#74).
            const best = bestSupplier(
                row,
                project.collected,
                project.suppliers,
                preference,
                project.buildQuantity,
                project.manualSuppliers
            );
            return (
                project.suppliers.some(s =>
                    isPartNumberDefined(row.partNumbers[s])
                ) &&
                (!best || best.partial)
            );
        }
    }
}

/** The BOM sheet: headers, then one line per matching row. Numbers in
 *  text, e.g. "Partial: 1,234", are formatted with `numbers` (#37). */
export function buildBomSheet(
    project: Project,
    preference: readonly SupplierId[],
    selection: ExportSelection,
    numbers: Numbers
): ExportSheet {
    const included = columns(project, preference, selection, numbers);
    const rows = project.rows
        .map((row, index) => ({ row, index }))
        .filter(({ row }) => matches(project, preference, row, selection.rows))
        .map(({ row, index }) =>
            included.map(column => column.value(row, index))
        );
    return {
        name: "BOM",
        table: true,
        rows: [included.map(column => column.header), ...rows],
        numberFormats: Object.fromEntries(
            included.flatMap((column, index) =>
                column.format ? [[index, column.format]] : []
            )
        ),
        widths: included.map(column => column.width)
    };
}

export interface InfoOptions {
    documentName: string;
    /** The BOM's file, for the source's path relative to it (#34); null
     *  if it wasn't saved yet. */
    documentPath: string | null;
    exportedAt: string;
    presetName: string | null;
    selection: ExportSelection;
    preference: readonly SupplierId[];
}

/** An Info sheet saying what the export contains and how prices were
 *  chosen (xlsx and ods only). */
export function buildInfoSheet(
    project: Project,
    bom: ExportSheet,
    options: InfoOptions
): ExportSheet {
    const {
        documentName,
        documentPath,
        exportedAt,
        presetName,
        selection,
        preference
    } = options;
    const sum = (header: string): number => {
        const index = bom.rows[0]!.indexOf(header);
        return index < 0
            ? 0
            : bom.rows
                  .slice(1)
                  .reduce<number>(
                      (total, row) =>
                          total +
                          (typeof row[index] === "number" ? row[index] : 0),
                      0
                  );
    };
    const rows: ExportCell[][] = [
        ["EEZ BOM checker export"],
        [],
        ["BOM", documentName],
        [
            "Source",
            project.source.path
                ? relativeToFile(documentPath, project.source.path)
                : "Created in EEZ BOM checker"
        ]
    ];
    if (project.source.variant) {
        rows.push(["KiCad variant", project.source.variant]);
    }
    rows.push(
        ["Exported", formatDateTime(exportedAt)],
        ["Filter", presetName ?? "Custom"],
        ["Rows", describeRowFilter(selection.rows)],
        ["Exported rows", bom.rows.length - 1],
        ["Build quantity", project.buildQuantity],
        [],
        [
            "Prices",
            `In ${baseCurrency()}. Order Qty is Qty × build quantity, raised to the MOQ and rounded up to the order multiple; the unit price is the price break for that quantity.`
        ],
        [
            "Best price",
            'The cheapest total among suppliers that have the whole order quantity in stock; equal totals go to the preferred supplier. When none has, the supplier with the most in stock, for what it has, e.g. "DigiKey (Partial: 44)".'
        ],
        [
            "Preferred suppliers",
            preference.map(s => SUPPLIERS[s].name).join(", ")
        ],
        ...(project.alternativesColumn
            ? [
                  [
                      "Approved alternatives",
                      alternativesPolicy() === "cheaper"
                          ? "Compared with the Value's part; Best_Alternative names the one bought where it costs less or the part isn't in stock."
                          : "Bought only where no supplier has the Value's part in full; Best_Alternative names the one bought."
                  ]
              ]
            : []),
        []
    );
    for (const supplier of project.suppliers) {
        const run = project.collected.runs[supplier];
        const collectedAt = lastCollectedAt(project.collected, supplier);
        const name = SUPPLIERS[supplier].name;
        rows.push([
            `${name} data`,
            collectedAt
                ? `Collected ${formatDateTime(collectedAt)}${!run || run.state === "complete" ? "" : ` (${run.state}${run.reason ? `: ${run.reason}` : ""})`}`
                : "Not collected"
        ]);
        if (selection.suppliers.includes(supplier)) {
            rows.push([
                `${name}_Total price (${baseCurrency()})`,
                sum(`${name}_Total price`)
            ]);
        }
    }
    if (selection.manual && !selection.partNumbersOnly) {
        for (const { name } of project.manualSuppliers) {
            rows.push([
                `${name}_Total price (${baseCurrency()})`,
                sum(`${name}_Total price`)
            ]);
        }
    }
    if (selection.best) {
        rows.push([
            `Best price total (${baseCurrency()})`,
            sum("Best_Total price")
        ]);
        if (project.buildQuantity > 1) {
            rows.push([
                `Best price total per unit (${baseCurrency()})`,
                sum("Best_Total price") / project.buildQuantity
            ]);
        }
    }
    return { name: "Info", rows, numberFormats: {}, widths: [28, 90] };
}
