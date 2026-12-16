// Approved alternatives (#97): manufacturer part numbers that may be bought
// instead of a row's own part, the Value. They never change the Value; the
// best price takes one only when the part itself can't be bought in full,
// or (by choice, in Settings) when one costs less. In KiCad they're the
// fields Alternative1, Alternative2…

import { partNumberKey } from "./model";
import { isPartNumberDefined, normalizeCell } from "./part-number";

/** The column's name in the table, exports and imports. */
export const ALTERNATIVES_HEADER = "Alternatives";

/** "Alternative1", "Alternative 2"…: the KiCad fields (and CSV columns)
 *  of a part's alternatives; `$1` is the number. */
const ALTERNATIVE_FIELD = /^alternative\s*(\d+)$/i;

/** The number of a field such as "Alternative2"; null for other fields. */
export function alternativeFieldNumber(name: string): number | null {
    const match = ALTERNATIVE_FIELD.exec(name.trim());
    return match ? Number(match[1]) : null;
}

/** The name of a new KiCad field for the `number`th alternative. */
export function alternativeFieldName(number: number): string {
    return `Alternative${number}`;
}

/** Whether a CSV header means alternatives: "Alternatives", "Alternative"
 *  or "Alternative1"… */
export function isAlternativesHeader(header: string): boolean {
    return (
        /^alternatives?$/i.test(header.trim()) ||
        alternativeFieldNumber(header) !== null
    );
}

/**
 * The alternatives in a cell's text: separated by commas, semicolons or
 * lines, trimmed, without "-" (no part) and repeats.
 */
export function parseAlternatives(text: string): string[] {
    const seen = new Set<string>();
    return text
        .split(/[,;\n]/)
        .map(normalizeCell)
        .filter(part => {
            const key = partNumberKey(part);
            if (!isPartNumberDefined(part) || seen.has(key)) {
                return false;
            }
            seen.add(key);
            return true;
        });
}

/**
 * Whether two manufacturer part numbers are the same part: alike but for
 * case, punctuation and leading zeros, as the suppliers' lookups match
 * them (Molex 22-01-3037 is 0022013037 at DigiKey).
 */
export function samePart(a: string, b: string): boolean {
    const key = (text: string) =>
        partNumberKey(text)
            .replace(/[^0-9A-Z]/g, "")
            .replace(/^0+/, "");
    return key(a) !== "" && key(a) === key(b);
}

/** A row's alternatives as one text, as the table shows them. */
export function formatAlternatives(
    alternatives: readonly string[] | undefined
): string {
    return (alternatives ?? []).join(", ");
}

/** When the best price takes an approved alternative: only when no
 *  supplier has the part itself in full, or whenever it costs less. */
export type AlternativesPolicy = "unavailable" | "cheaper";

export const ALTERNATIVES_POLICIES: readonly AlternativesPolicy[] = [
    "unavailable",
    "cheaper"
];

export const DEFAULT_ALTERNATIVES_POLICY: AlternativesPolicy = "unavailable";

let policy: AlternativesPolicy = DEFAULT_ALTERNATIVES_POLICY;

/**
 * The policy of Settings → General. Like the base currency, it's set when
 * the settings are read, so the price calculations needn't pass it on.
 */
export function alternativesPolicy(): AlternativesPolicy {
    return policy;
}

export function setAlternativesPolicy(value: AlternativesPolicy): void {
    policy = value;
}
