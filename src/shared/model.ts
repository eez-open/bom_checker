// BOM data model shared by the main process and the UI. The project file
// format (project-file.ts) stores exactly these types.

/** Suppliers with an API. Arrow has one per inventory source (#62), e.g.
 *  "Arrow (EUROPE)", which share Arrow's settings. */
export const SUPPLIER_IDS = [
    "digikey",
    "mouser",
    "tme",
    "lcsc",
    "farnell",
    "arrow-europe",
    "arrow-acna",
    "arrow-asia",
    "arrow-verical"
] as const;
export type SupplierId = (typeof SUPPLIER_IDS)[number];

export type ColumnType = "text" | "number";

export interface CustomColumn {
    id: string;
    name: string;
    type: ColumnType;
}

export type CustomValue = string | number;

export interface BomRow {
    id: string;
    reference: string;
    value: string;
    /** May be a decimal, e.g. 0.004 (metres of tape). */
    qty: number;
    footprint: string;
    /** Trimmed supplier part numbers. A missing entry means "none". */
    partNumbers: Partial<Record<SupplierId, string>>;
    /** Custom column values, keyed by `CustomColumn.id`. */
    custom: Record<string, CustomValue>;
    /** What was typed for suppliers without an API, keyed by
     *  `ManualSupplier.id`. */
    manual?: Record<string, ManualOffer>;
    /** Confirmed by the user (#86): order more than needed, up to a price
     *  break, where that costs less in total. */
    buyToBreak?: true;
    /** Approved alternatives (#97): manufacturer part numbers that may be
     *  bought instead of the Value's part, in order. Never empty. */
    alternatives?: string[];
}

/** A supplier without an API (#20), e.g. a local shop or an enclosure
 *  maker: its part numbers, prices and stock are typed into the table. */
export interface ManualSupplier {
    id: string;
    name: string;
}

export type ManualField =
    "partNumber" | "unitPrice" | "stock" | "moq" | "oneTime";

/** Price breaks of a supplier without an API: the unit price from 1, and
 *  up to this many more (#51). */
export const MAX_MANUAL_PRICE_BREAKS = 3;

/** One row's data for a supplier without an API. Prices are in the base
 *  currency (EUR unless Settings → General has another, #93); no
 *  stock means it's always available, e.g. made to order. */
export interface ManualOffer {
    partNumber?: string;
    /** The unit price from 1 piece on. */
    unitPrice?: number;
    /** Lower unit prices for larger quantities (#51): from `qty` on, each
     *  part costs `unitPrice`. Ascending, all above 1; at most
     *  `MAX_MANUAL_PRICE_BREAKS`. Only with a `unitPrice`. */
    priceBreaks?: PriceBreak[];
    stock?: number;
    moq?: number;
    /** A one-time cost (#53), e.g. a stencil or tooling: Qty isn't
     *  multiplied by the build quantity. */
    oneTime?: true;
}

export interface ProjectSource {
    kind: "manual" | "csv" | "kicad";
    /** File the BOM was imported from. */
    path?: string;
    /** KiCad design variant. */
    variant?: string;
    /** ISO 8601 time of the import. */
    importedAt?: string;
    /**
     * KiCad's values at the last import or sync, by reference and BOM
     * column ("value", "footprint", "pn:mouser", "custom:<id>"). Sync
     * KiCad… compares them with the project and the BOM to tell changes
     * made in KiCad from changes made in the BOM.
     */
    kicadValues?: Record<string, Record<string, string>>;
    /**
     * When Unify part numbers last changed a BOM from KiCad (#96), as ISO
     * 8601: the KiCad project doesn't have the changes yet. Update KiCad…
     * and Sync KiCad… remove it.
     */
    unifiedAt?: string;
}

export const PROJECT_SCHEMA_VERSION = 10;

export const MAX_BUILD_QUANTITY = 1_000_000;

export interface Project {
    schemaVersion: typeof PROJECT_SCHEMA_VERSION;
    /** Random; finds the data kept on the computer for a BOM that was
     *  moved or renamed outside the app (#68). Files before format 8 get
     *  one when read. */
    id?: string;
    source: ProjectSource;
    /** Suppliers that have a part-number column, in `SUPPLIER_IDS` order. */
    suppliers: SupplierId[];
    customColumns: CustomColumn[];
    /** The BOM has an Alternatives column (#97). */
    alternativesColumn?: true;
    /** Suppliers without an API, in the order they were added. */
    manualSuppliers: ManualSupplier[];
    rows: BomRow[];
    /** How many units (e.g. boards) to build: every row's Qty is multiplied
     *  by it for order quantities, prices and availability. */
    buildQuantity: number;
    /** Data collected from suppliers. Not part of the undo history: undo
     *  and redo keep the latest collected data. */
    collected: CollectedData;
}

// --- Collected supplier data --------------------------------------------------

export type Lifecycle =
    | "active"
    | "new"
    | "nrnd"
    | "eol"
    | "special-order"
    | "obsolete"
    | "not-orderable";

export interface PriceBreak {
    qty: number;
    /** In `SupplierOffer.currency`. */
    unitPrice: number;
}

/** One orderable item (a specific packaging) as reported by a supplier. */
export interface SupplierOffer {
    supplierPartNumber: string;
    manufacturer: string;
    manufacturerPartNumber: string;
    description: string;
    packaging?: string;
    stockQty: number;
    moq: number;
    /** 1 when the supplier doesn't report one. */
    orderMultiple: number;
    /** Ascending by quantity. */
    priceBreaks: PriceBreak[];
    /** "account": the user's own prices; "list": public prices;
     *  "unknown": the supplier doesn't say. */
    priceKind: "account" | "list" | "unknown";
    /** ISO 4217 code, as reported by the supplier. */
    currency: string;
    lifecycle: Lifecycle | null;
    /** The supplier's own status text, shown in tooltips. */
    lifecycleRaw: string | null;
    rohs: string | null;
    productUrl?: string;
    datasheetUrl?: string;
    /** Caveats worth showing, e.g. "Prices include VAT". */
    notes?: string[];
}

export type LookupOutcome =
    | {
          status: "found";
          offer: SupplierOffer;
          /** "mpn": the cell held a manufacturer part number. */
          matchedBy: "supplierPartNumber" | "mpn";
      }
    | { status: "notFound" }
    | { status: "ambiguous"; candidates: SupplierOffer[] }
    | { status: "error"; message: string };

export type LookupResult = LookupOutcome & {
    runId: string;
    fetchedAt: string;
};

export interface CollectionRun {
    id: string;
    startedAt: string;
    endedAt?: string;
    state: "running" | "complete" | "interrupted";
    /** Why an interrupted run stopped, e.g. "Daily request limit reached". */
    reason?: string;
}

export interface CollectedData {
    /** By supplier, then by `partNumberKey()` of the part number. */
    results: Partial<Record<SupplierId, Record<string, LookupResult>>>;
    /** The latest run per supplier; "Continue" resumes it. */
    runs: Partial<Record<SupplierId, CollectionRun>>;
}

/** Results are stored per part number, not per row: a part number used in
 *  several rows is looked up once, and editing a cell picks up whatever was
 *  collected for its new value. */
export function partNumberKey(partNumber: string): string {
    return partNumber.trim().toUpperCase();
}

/** The editable mandatory columns; "Row" is computed. */
export type BaseField = "reference" | "value" | "qty" | "footprint";

export interface BaseColumn {
    field: BaseField | "row";
    header: string;
    type: ColumnType;
}

/** Mandatory columns every BOM table has (scope: "mandatory fields"). */
export const BASE_COLUMNS: readonly BaseColumn[] = [
    { field: "row", header: "Row", type: "number" },
    { field: "reference", header: "Reference", type: "text" },
    { field: "value", header: "Value", type: "text" },
    { field: "qty", header: "Qty", type: "number" },
    { field: "footprint", header: "Footprint", type: "text" }
];

/** Identifies an editable cell's column. */
export type ColumnKey =
    | { kind: "base"; field: BaseField }
    | { kind: "partNumber"; supplier: SupplierId }
    | { kind: "custom"; id: string }
    | { kind: "manual"; supplier: string; field: ManualField }
    | { kind: "alternatives" };
