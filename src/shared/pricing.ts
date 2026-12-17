// Order quantity, price, availability and best supplier ("BOM checker
// architecture.md", 5.3). Calculated from the BOM and the collected data
// whenever they are shown, so changing Qty updates everything at once.

import {
    partNumberKey,
    type BomRow,
    type CollectedData,
    type LookupResult,
    type ManualOffer,
    type ManualSupplier,
    type PriceBreak,
    type Project,
    type SupplierId,
    type SupplierOffer
} from "./model";
import { alternativesPolicy, samePart } from "./alternatives";
import { componentTypeColumn, hasComponentType } from "./component-type";
import { baseCurrency } from "./currency";
import { hasAlternatives, isPartNumberDefined } from "./part-number";

export type Availability =
    | { kind: "in-stock" }
    | { kind: "partial"; stock: number }
    | { kind: "out-of-stock" }
    | { kind: "not-orderable" };

/** The quantity to buy: the BOM quantity, at least the MOQ, rounded up to
 *  the order multiple. 0 when the BOM needs none. */
export function orderQuantity(
    qty: number,
    moq: number,
    multiple: number
): number {
    if (qty <= 0) {
        return 0;
    }
    const step = Math.max(1, multiple);
    // Decimal quantities (0.004 m × 1250 = 5.000000000000001) mustn't add
    // a whole package.
    const packages = Number((Math.max(qty, moq) / step).toFixed(9));
    return Math.ceil(packages) * step;
}

/** The unit price of the largest break at or below `quantity`. Below the
 *  first break, its price is used and `belowFirstBreak` is set. */
export function priceAt(
    breaks: readonly PriceBreak[],
    quantity: number
): { unitPrice: number; belowFirstBreak: boolean } | null {
    const first = breaks[0];
    if (!first) {
        return null;
    }
    let chosen = first;
    for (const priceBreak of breaks) {
        if (priceBreak.qty <= quantity) {
            chosen = priceBreak;
        }
    }
    return {
        unitPrice: chosen.unitPrice,
        belowFirstBreak: quantity < first.qty
    };
}

/** More than needed, up to a price break, that costs less in total (#86):
 *  10 at 0.02 instead of 5 at 0.10. */
export interface CheaperBreak {
    orderQty: number;
    /** In the offer's currency, as `total`. */
    unitPrice: number;
    total: number;
}

/** A saving smaller than this, in the offer's currency, isn't worth
 *  ordering more for. */
const MIN_SAVING = 0.01;

/**
 * The quantity above `orderQty` that costs the least in total, if that's
 * less than `orderQty` costs (#86): a price break's quantity, rounded up to
 * the order multiple, that the supplier has in stock. Null when there's
 * none.
 */
export function cheaperBreak(
    offer: SupplierOffer,
    orderQty: number
): CheaperBreak | null {
    const price = priceAt(offer.priceBreaks, orderQty);
    if (!price || orderQty <= 0) {
        return null;
    }
    let limit = price.unitPrice * orderQty - MIN_SAVING;
    let cheaper: CheaperBreak | null = null;
    for (const priceBreak of offer.priceBreaks) {
        if (priceBreak.qty <= orderQty) {
            continue;
        }
        const quantity = orderQuantity(
            priceBreak.qty,
            offer.moq,
            offer.orderMultiple
        );
        const unitPrice = priceAt(offer.priceBreaks, quantity)!.unitPrice;
        const total = unitPrice * quantity;
        if (quantity <= offer.stockQty && total < limit) {
            cheaper = { orderQty: quantity, unitPrice, total };
            // A later break must cost less still.
            limit = total;
        }
    }
    return cheaper;
}

/** Calculated values for one row and supplier. */
export interface SupplierLine {
    result: LookupResult;
    /** Set when the part was found. */
    offer: SupplierOffer | null;
    orderQty: number | null;
    /** In the offer's currency. */
    unitPrice: number | null;
    belowFirstBreak: boolean;
    inBaseCurrency: boolean;
    /** In the base currency; null if prices are missing or in another
     *  currency. */
    total: number | null;
    availability: Availability | null;
    /** A price break above the order quantity that costs less in total
     *  (#86), in stock; the row isn't ordered up to it. */
    cheaper: CheaperBreak | null;
    /** The order quantity before it was raised to a price break that costs
     *  less, for a row that is ordered up to it (`buyToBreak`, #86). */
    raisedFrom: number | null;
}

/** Null when the row has no usable part number or nothing was collected.
 *  The row's Qty is multiplied by `buildQuantity`. */
export function supplierLine(
    row: BomRow,
    supplier: SupplierId,
    collected: CollectedData,
    buildQuantity: number
): SupplierLine | null {
    const partNumber = row.partNumbers[supplier];
    if (!isPartNumberDefined(partNumber) || hasAlternatives(partNumber)) {
        return null;
    }
    const result = collected.results[supplier]?.[partNumberKey(partNumber!)];
    if (!result) {
        return null;
    }
    if (result.status !== "found") {
        return {
            result,
            offer: null,
            orderQty: null,
            unitPrice: null,
            belowFirstBreak: false,
            inBaseCurrency: true,
            total: null,
            availability: null,
            cheaper: null,
            raisedFrom: null
        };
    }
    return lineFor(result, row.qty * buildQuantity, row.buyToBreak === true);
}

/**
 * Order quantity, price, total and availability of a found offer.
 *
 * @param buyToBreak order up to a price break that costs less in total
 *   (#86), where the supplier has one in stock.
 */
function lineFor(
    result: Extract<LookupResult, { status: "found" }>,
    quantity: number,
    buyToBreak: boolean
): SupplierLine {
    const { offer } = result;
    const orderQty = orderQuantity(quantity, offer.moq, offer.orderMultiple);
    const price = priceAt(offer.priceBreaks, orderQty);
    // An offer without prices has none in another currency, also when the
    // supplier names no currency for it (#84: Mouser takes it from the
    // prices).
    const inBaseCurrency =
        offer.currency === baseCurrency() || offer.priceBreaks.length === 0;
    const availability = availabilityOf(offer, orderQty);
    const line: SupplierLine = {
        result,
        offer,
        orderQty,
        unitPrice: price?.unitPrice ?? null,
        belowFirstBreak: price?.belowFirstBreak ?? false,
        inBaseCurrency,
        total: inBaseCurrency && price ? price.unitPrice * orderQty : null,
        availability,
        // Only of what can be ordered as it is.
        cheaper:
            availability.kind === "in-stock"
                ? cheaperBreak(offer, orderQty)
                : null,
        raisedFrom: null
    };
    if (!buyToBreak || !line.cheaper) {
        return line;
    }
    return {
        ...line,
        orderQty: line.cheaper.orderQty,
        unitPrice: line.cheaper.unitPrice,
        belowFirstBreak: false,
        total: inBaseCurrency ? line.cheaper.total : null,
        cheaper: null,
        raisedFrom: orderQty
    };
}

/**
 * The line of an approved alternative (#97) at a supplier, from what was
 * collected for its manufacturer part number. When the supplier has
 * several items, the best for the order quantity (`choose`) of those that
 * are the part, e.g. cut tape and a reel. Null when nothing was found.
 */
export function alternativeLine(
    row: BomRow,
    alternative: string,
    supplier: SupplierId,
    collected: CollectedData,
    buildQuantity: number
): SupplierLine | null {
    const result = collected.results[supplier]?.[partNumberKey(alternative)];
    const quantity = row.qty * buildQuantity;
    const buyToBreak = row.buyToBreak === true;
    if (result?.status === "found") {
        return lineFor(result, quantity, buyToBreak);
    }
    if (result?.status !== "ambiguous") {
        return null;
    }
    const options = result.candidates
        .filter(offer => samePart(offer.manufacturerPartNumber, alternative))
        .map((offer): Option => ({
            supplier,
            alternative,
            line: lineFor(
                { ...result, status: "found", offer, matchedBy: "mpn" },
                quantity,
                buyToBreak
            )
        }));
    return choose(options, () => 0)?.line ?? null;
}

/** The lines of a row's approved alternatives (#97) at its suppliers. */
function alternativeOptions(
    row: BomRow,
    collected: CollectedData,
    suppliers: readonly SupplierId[],
    buildQuantity: number
): Option[] {
    return (row.alternatives ?? []).flatMap(alternative =>
        suppliers.flatMap(supplier => {
            const line = alternativeLine(
                row,
                alternative,
                supplier,
                collected,
                buildQuantity
            );
            return line ? [{ supplier, line, alternative }] : [];
        })
    );
}

/** A supplier without an API's price breaks (#51): the unit price from 1,
 *  then the lower prices for larger quantities. */
export function manualPriceBreaks(
    offer: ManualOffer | undefined
): PriceBreak[] {
    return offer?.unitPrice === undefined
        ? []
        : [
              { qty: 1, unitPrice: offer.unitPrice },
              ...(offer.priceBreaks ?? [])
          ];
}

/**
 * The line of a supplier without an API (#20), from what was typed: the
 * unit price in the base currency with its price breaks (#51), the MOQ
 * and the stock,
 * where no stock means always available (e.g. made to order). A one-time
 * item (#53) isn't multiplied by the build quantity. Null when nothing was
 * typed.
 */
export function manualLine(
    row: BomRow,
    supplier: ManualSupplier,
    buildQuantity: number
): SupplierLine | null {
    const entry = row.manual?.[supplier.id];
    if (!entry || (entry.unitPrice === undefined && !entry.partNumber)) {
        return null;
    }
    const offer: SupplierOffer = {
        supplierPartNumber: entry.partNumber ?? "",
        manufacturer: "",
        manufacturerPartNumber: "",
        description: "",
        stockQty: entry.stock ?? Number.POSITIVE_INFINITY,
        moq: entry.moq ?? 1,
        orderMultiple: 1,
        priceBreaks: manualPriceBreaks(entry),
        priceKind: "unknown",
        currency: baseCurrency(),
        lifecycle: null,
        lifecycleRaw: null,
        rohs: null
    };
    return lineFor(
        {
            status: "found",
            offer,
            matchedBy: "supplierPartNumber",
            runId: "",
            fetchedAt: ""
        },
        entry.oneTime ? row.qty : row.qty * buildQuantity,
        row.buyToBreak === true
    );
}

function availabilityOf(offer: SupplierOffer, orderQty: number): Availability {
    if (offer.lifecycle === "not-orderable") {
        return { kind: "not-orderable" };
    }
    if (offer.stockQty >= orderQty) {
        return { kind: "in-stock" };
    }
    return offer.stockQty > 0
        ? { kind: "partial", stock: offer.stockQty }
        : { kind: "out-of-stock" };
}

/**
 * A supplier's line for only what it has in stock (#74), when that's less
 * than the order quantity: the stock rounded down to the order multiple,
 * at the price break for that quantity. Null when that's nothing or below
 * the MOQ, so nothing can be ordered.
 */
function inStockLine(line: SupplierLine): SupplierLine | null {
    const { offer } = line;
    if (!offer || line.availability?.kind !== "partial") {
        return null;
    }
    const step = Math.max(1, offer.orderMultiple);
    const orderQty = Math.floor(offer.stockQty / step) * step;
    const price = priceAt(offer.priceBreaks, orderQty);
    if (orderQty <= 0 || orderQty < offer.moq || !price) {
        return null;
    }
    return {
        ...line,
        orderQty,
        unitPrice: price.unitPrice,
        belowFirstBreak: price.belowFirstBreak,
        total: line.inBaseCurrency ? price.unitPrice * orderQty : null
    };
}

export interface BestChoice {
    /** A `SupplierId`, or the id of a supplier without an API. */
    supplier: string;
    /** The approved alternative (#97) bought instead of the row's own
     *  part; null for the part itself. */
    alternative: string | null;
    line: SupplierLine & {
        offer: SupplierOffer;
        orderQty: number;
        total: number;
    };
    /** No supplier has the whole order quantity in stock (#74): this one
     *  has the most, and `line` is for only what it has. */
    partial: boolean;
    /** Ordering more, up to a price break of this supplier (maybe another
     *  one), costs less than `line` (#86); the row isn't ordered up to
     *  price breaks. Totals are in the base currency. */
    cheaper: (CheaperBreak & { supplier: string }) | null;
}

/** A supplier's line for the row's own part or an alternative (#97). */
interface Option {
    supplier: string;
    alternative: string | null;
    line: SupplierLine;
}

/**
 * The cheapest supplier by total price that has the whole order quantity
 * in stock and prices in the base currency. Equal totals go to the
 * supplier earlier in `preference`; suppliers without an API come after
 * those with one.
 *
 * When none has the whole quantity, the one with the most in stock, for
 * what it has (`partial`, #74); equal quantities go to the lower unit
 * price, then as above. Null when no supplier can sell any of it at a
 * price in the base currency.
 *
 * A row that is ordered up to price breaks (`buyToBreak`, #86) has each
 * supplier's line at the quantity that costs the least there, so the same
 * comparison finds the cheapest. For other rows, `cheaper` is the least
 * that any supplier's price break costs, if that's less than the best.
 *
 * A row's approved alternatives (#97) are compared too when no supplier
 * has the row's own part in full, or, with the policy "cheaper", always;
 * on equal terms the row's own part wins, then the first alternative.
 */
export function bestSupplier(
    row: BomRow,
    collected: CollectedData,
    suppliers: readonly SupplierId[],
    preference: readonly SupplierId[],
    buildQuantity: number,
    manual: readonly ManualSupplier[] = []
): BestChoice | null {
    const options: Option[] = [];
    for (const supplier of suppliers) {
        const line = supplierLine(row, supplier, collected, buildQuantity);
        if (line) {
            options.push({ supplier, line, alternative: null });
        }
    }
    for (const supplier of manual) {
        const line = manualLine(row, supplier, buildQuantity);
        if (line) {
            options.push({ supplier: supplier.id, line, alternative: null });
        }
    }
    const rank = (supplier: string) => {
        const index = preference.indexOf(supplier as SupplierId);
        return index >= 0
            ? index
            : preference.length + manual.findIndex(m => m.id === supplier);
    };
    const own = choose(options, rank);
    if (
        !row.alternatives ||
        (own && !own.partial && alternativesPolicy() === "unavailable")
    ) {
        return own;
    }
    const order = (alternative: string | null) =>
        alternative === null ? 0 : 1 + row.alternatives!.indexOf(alternative);
    return choose(
        [
            ...options,
            ...alternativeOptions(row, collected, suppliers, buildQuantity)
        ],
        rank,
        order
    );
}

/**
 * The best of `options` (see `bestSupplier`): in full and cheapest, else
 * the most in stock. Ties go to the lower `order` (the row's own part
 * before its alternatives), then the lower `rank` (preferred suppliers).
 */
function choose(
    options: readonly Option[],
    rank: (supplier: string) => number,
    order: (alternative: string | null) => number = () => 0
): BestChoice | null {
    const candidates: BestChoice[] = [];
    const partial: BestChoice[] = [];
    const usable = (line: SupplierLine | null): line is BestChoice["line"] =>
        Boolean(line?.offer && line.orderQty && line.total !== null);
    for (const { supplier, alternative, line } of options) {
        if (line.availability?.kind === "in-stock") {
            if (usable(line)) {
                candidates.push({
                    supplier,
                    alternative,
                    line,
                    partial: false,
                    cheaper: null
                });
            }
            continue;
        }
        const inStock = inStockLine(line);
        if (usable(inStock)) {
            partial.push({
                supplier,
                alternative,
                line: inStock,
                partial: true,
                cheaper: null
            });
        }
    }
    const tie = (a: BestChoice, b: BestChoice) =>
        order(a.alternative) - order(b.alternative) ||
        rank(a.supplier) - rank(b.supplier);
    candidates.sort((a, b) => a.line.total - b.line.total || tie(a, b));
    const best = candidates[0];
    if (best) {
        // In the order above, so equal totals go to the same supplier. Only
        // of the same part: another one isn't what was asked about.
        let cheaper: BestChoice["cheaper"] = null;
        for (const { supplier, alternative, line } of candidates) {
            if (
                alternative === best.alternative &&
                line.cheaper &&
                line.cheaper.total <
                    (cheaper?.total ?? best.line.total - MIN_SAVING)
            ) {
                cheaper = { ...line.cheaper, supplier };
            }
        }
        return { ...best, cheaper };
    }
    partial.sort(
        (a, b) =>
            b.line.orderQty - a.line.orderQty ||
            a.line.total - b.line.total ||
            tie(a, b)
    );
    return partial[0] ?? null;
}

/**
 * Whether any supplier has some of the row in stock, also one that can't
 * sell it at a price in the base currency. Tells a row without a best
 * price that has none in stock anywhere from one whose suppliers can't
 * sell what they have (#74), e.g. less than their MOQ, or an item is
 * still to be chosen from several. A supplier without an API with no stock
 * typed counts as having it.
 */
export function anyInStock(row: BomRow, project: Project): boolean {
    const inStock = (line: SupplierLine | null) =>
        (line?.offer?.stockQty ?? 0) > 0 ||
        (line?.result.status === "ambiguous" &&
            line.result.candidates.some(offer => offer.stockQty > 0));
    return (
        project.suppliers.some(s =>
            inStock(
                supplierLine(row, s, project.collected, project.buildQuantity)
            )
        ) ||
        project.manualSuppliers.some(s =>
            inStock(manualLine(row, s, project.buildQuantity))
        ) ||
        alternativeOptions(
            row,
            project.collected,
            project.suppliers,
            project.buildQuantity
        ).some(option => inStock(option.line))
    );
}

export interface BomTotals {
    /** Sum of the best totals. */
    total: number;
    /** Rows with a best supplier, also those in `partial`. */
    covered: number;
    /** Rows that no supplier has enough stock for, whose best price is
     *  for only what one has (#74). */
    partial: number;
    /** Rows with supplier data but no supplier that can deliver any. */
    uncovered: number;
    /** Rows that cost less when more is ordered, up to a price break, and
     *  aren't ordered so (#86). */
    cheaper: number;
    /** What ordering them so would save. */
    saving: number;
}

export function bomTotals(
    project: Project,
    preference: readonly SupplierId[]
): BomTotals {
    const totals: BomTotals = {
        total: 0,
        covered: 0,
        partial: 0,
        uncovered: 0,
        cheaper: 0,
        saving: 0
    };
    for (const row of project.rows) {
        const best = bestSupplier(
            row,
            project.collected,
            project.suppliers,
            preference,
            project.buildQuantity,
            project.manualSuppliers
        );
        if (best) {
            totals.total += best.line.total;
            totals.covered++;
            totals.partial += best.partial ? 1 : 0;
            if (best.cheaper) {
                totals.cheaper++;
                totals.saving += best.line.total - best.cheaper.total;
            }
        } else if (hasSupplierData(row, project)) {
            totals.uncovered++;
        }
    }
    return totals;
}

/** Whether any supplier has data for the row: collected, also for its
 *  approved alternatives (#97), or typed in. */
export function hasSupplierData(row: BomRow, project: Project): boolean {
    return (
        project.suppliers.some(s =>
            supplierLine(row, s, project.collected, project.buildQuantity)
        ) ||
        project.manualSuppliers.some(s =>
            manualLine(row, s, project.buildQuantity)
        ) ||
        alternativeOptions(
            row,
            project.collected,
            project.suppliers,
            project.buildQuantity
        ).length > 0
    );
}

export interface ColumnTotal {
    /** Sum of the supplier's total prices. */
    total: number;
    /** Rows with a total price; the others have none (no part number, not
     *  found, no price, or a price in another currency). */
    priced: number;
}

export function supplierTotal(
    project: Project,
    supplier: SupplierId
): ColumnTotal {
    const sum: ColumnTotal = { total: 0, priced: 0 };
    for (const row of project.rows) {
        const total = supplierLine(
            row,
            supplier,
            project.collected,
            project.buildQuantity
        )?.total;
        if (total != null) {
            sum.total += total;
            sum.priced++;
        }
    }
    return sum;
}

/** Suppliers whose collected prices (for this BOM, approved alternatives
 *  too) aren't in the base currency, with those currencies; "" when the
 *  supplier didn't name it. */
export function foreignCurrencies(
    project: Project
): Partial<Record<SupplierId, string[]>> {
    const found: Partial<Record<SupplierId, Set<string>>> = {};
    const note = (supplier: SupplierId, line: SupplierLine | null) => {
        if (line?.offer && !line.inBaseCurrency) {
            (found[supplier] ??= new Set()).add(line.offer.currency);
        }
    };
    for (const row of project.rows) {
        for (const supplier of project.suppliers) {
            note(
                supplier,
                supplierLine(
                    row,
                    supplier,
                    project.collected,
                    project.buildQuantity
                )
            );
        }
        for (const option of alternativeOptions(
            row,
            project.collected,
            project.suppliers,
            project.buildQuantity
        )) {
            note(option.supplier as SupplierId, option.line);
        }
    }
    return Object.fromEntries(
        Object.entries(found).map(([supplier, set]) => [supplier, [...set]])
    );
}

/**
 * Whether a row belongs in a rows filter: "best:<supplier>" when that
 * supplier has its best price, also for only part of the quantity;
 * "partial" when its best price is for only part of it (#74); "none" when
 * it has supplier data but no best price; "type:<type>" when it has parts
 * of that Component type (#104); anything else for all rows.
 */
export function matchesRowView(
    row: BomRow,
    project: Project,
    preference: readonly SupplierId[],
    view: string
): boolean {
    if (view === "all") {
        return true;
    }
    if (view.startsWith("type:")) {
        const column = componentTypeColumn(project);
        return (
            column !== undefined &&
            hasComponentType(row, column, view.slice("type:".length))
        );
    }
    const best = bestSupplier(
        row,
        project.collected,
        project.suppliers,
        preference,
        project.buildQuantity,
        project.manualSuppliers
    );
    if (view === "none") {
        return !best && hasSupplierData(row, project);
    }
    if (view === "partial") {
        return best?.partial === true;
    }
    return best !== null && view === `best:${best.supplier}`;
}

/** The Total price column of a supplier without an API, added up. */
export function manualTotal(
    project: Project,
    supplier: ManualSupplier
): ColumnTotal {
    const sum: ColumnTotal = { total: 0, priced: 0 };
    for (const row of project.rows) {
        const total = manualLine(row, supplier, project.buildQuantity)?.total;
        if (total != null) {
            sum.total += total;
            sum.priced++;
        }
    }
    return sum;
}
