// Maps each supplier's product status to one scale ("BOM checker
// architecture.md", 5.4). Unknown texts give null; the raw text is kept in
// the offer and shown in tooltips.

import type { Lifecycle } from "./model";

/** Least to most severe; used when a supplier reports several flags. */
export const LIFECYCLE_SEVERITY: readonly Lifecycle[] = [
    "active",
    "new",
    "special-order",
    "nrnd",
    "eol",
    "obsolete",
    "not-orderable"
];

export const LIFECYCLE_LABELS: Record<Lifecycle, string> = {
    active: "Active",
    new: "New",
    "special-order": "Special order",
    nrnd: "NRND",
    eol: "Last time buy / EOL",
    obsolete: "Obsolete",
    "not-orderable": "Not orderable"
};

const DIGIKEY: Record<string, Lifecycle> = {
    active: "active",
    preliminary: "new",
    "not for new designs": "nrnd",
    "last time buy": "eol",
    obsolete: "obsolete",
    "discontinued at digi-key": "obsolete"
};

const MOUSER: Record<string, Lifecycle> = {
    "new product": "new",
    "new at mouser": "new",
    "not recommended for new designs": "nrnd",
    "end of life": "eol",
    obsolete: "obsolete",
    "factory special order": "special-order"
};

const TME: Record<string, Lifecycle> = {
    NEW: "new",
    ONLY_FOR_SPECIAL_ORDER: "special-order",
    AVAILABLE_WHILE_STOCKS_LAST: "eol",
    MOQ_VALID_WHILE_STOCKS_LAST: "eol",
    NOT_IN_OFFER: "not-orderable",
    CANNOT_BE_ORDERED: "not-orderable",
    PRODUCT_BLOCKED: "not-orderable",
    INVALID: "not-orderable"
};

/** DigiKey `ProductStatus.Status` (requested in English). */
export function digikeyLifecycle(
    status: string | null | undefined
): Lifecycle | null {
    return status ? (DIGIKEY[status.trim().toLowerCase()] ?? null) : null;
}

/** Mouser leaves `LifecycleStatus` out for active parts (seen in real
 *  responses; to be confirmed with live data). */
export function mouserLifecycle(
    status: string | null | undefined,
    discontinued: boolean
): Lifecycle | null {
    if (discontinued) {
        return "obsolete";
    }
    if (!status) {
        return "active";
    }
    return MOUSER[status.trim().toLowerCase()] ?? null;
}

/** Arrow's `status` (#62), the part's lifecycle as text, e.g. "Active",
 *  "Obsolete" or "Not Recommended for New Designs". */
export function arrowLifecycle(
    status: string | null | undefined
): Lifecycle | null {
    const text = status?.trim().toLowerCase() ?? "";
    if (text === "") {
        return null;
    }
    const rules: [RegExp, Lifecycle][] = [
        [/obsolete|discontinued|inactive/, "obsolete"],
        [/end of life|\beol\b|last time buy|\bltb\b/, "eol"],
        [/not recommended|\bnrnd\b/, "nrnd"],
        [/\bnew\b|preliminary|introduc/, "new"],
        [/active|production/, "active"]
    ];
    return rules.find(([pattern]) => pattern.test(text))?.[1] ?? null;
}

/** LCSC only says whether a product is on sale. */
export function lcscLifecycle(
    isOnSale: boolean | null | undefined
): Lifecycle | null {
    if (isOnSale === true) {
        return "active";
    }
    return isOnSale === false ? "not-orderable" : null;
}

const FARNELL_STATUS: Record<string, Lifecycle> = {
    STOCKED: "active",
    DIRECT_SHIP: "active",
    NO_LONGER_STOCKED: "eol",
    NO_LONGER_MANUFACTURED: "obsolete"
};

/** Farnell's `releaseStatusCode` (#101): 1 extending the range, 2 direct
 *  ship, 4 active, 6 to be discontinued, 7 discontinued. */
const FARNELL_RELEASE: Record<number, Lifecycle> = {
    1: "new",
    2: "active",
    4: "active",
    6: "eol",
    7: "obsolete"
};

/** Farnell's `productStatus`, `releaseStatusCode` and `isSpecialOrder`
 *  (#101); the most severe one counts. */
export function farnellLifecycle(
    status: string | null | undefined,
    releaseStatus: number | null,
    specialOrder: boolean
): Lifecycle | null {
    const values = [
        FARNELL_STATUS[status?.trim().toUpperCase() ?? ""],
        releaseStatus === null ? undefined : FARNELL_RELEASE[releaseStatus],
        specialOrder ? ("special-order" as const) : undefined
    ].filter(isDefined);
    return values.length > 0 ? mostSevere(values) : null;
}

/** TME reports a set of flags; the most severe one counts. */
export function tmeLifecycle(flags: readonly string[]): Lifecycle {
    return mostSevere(
        flags.map(flag => TME[flag.toUpperCase()]).filter(isDefined)
    );
}

export function mostSevere(values: readonly Lifecycle[]): Lifecycle {
    return values.reduce<Lifecycle>(
        (worst, value) =>
            LIFECYCLE_SEVERITY.indexOf(value) >
            LIFECYCLE_SEVERITY.indexOf(worst)
                ? value
                : worst,
        "active"
    );
}

function isDefined<T>(value: T | undefined): value is T {
    return value !== undefined;
}
