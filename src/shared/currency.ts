// The currency prices are compared and added up in (#93): EUR unless
// Settings → General chooses another. Prices aren't converted: suppliers
// are asked for this currency, and prices in any other are left out of
// totals and the best price ("BOM checker architecture.md", 5.5).

/** Currencies that can be chosen: those DigiKey's API offers, which cover
 *  the other suppliers' too. */
export const CURRENCIES = [
    ["EUR", "Euro"],
    ["USD", "US dollar"],
    ["GBP", "Pound sterling"],
    ["CHF", "Swiss franc"],
    ["CZK", "Czech koruna"],
    ["DKK", "Danish krone"],
    ["HUF", "Hungarian forint"],
    ["NOK", "Norwegian krone"],
    ["PLN", "Polish złoty"],
    ["RON", "Romanian leu"],
    ["SEK", "Swedish krona"],
    ["CAD", "Canadian dollar"],
    ["AUD", "Australian dollar"],
    ["NZD", "New Zealand dollar"],
    ["JPY", "Japanese yen"],
    ["CNY", "Chinese yuan"],
    ["HKD", "Hong Kong dollar"],
    ["TWD", "New Taiwan dollar"],
    ["KRW", "South Korean won"],
    ["SGD", "Singapore dollar"],
    ["MYR", "Malaysian ringgit"],
    ["THB", "Thai baht"],
    ["PHP", "Philippine peso"],
    ["INR", "Indian rupee"],
    ["ILS", "Israeli new shekel"],
    ["ZAR", "South African rand"]
] as const;

export type CurrencyCode = (typeof CURRENCIES)[number][0];

export const CURRENCY_CODES: readonly string[] = CURRENCIES.map(
    ([code]) => code
);

export const DEFAULT_CURRENCY: CurrencyCode = "EUR";

export function isCurrencyCode(value: unknown): value is CurrencyCode {
    return CURRENCY_CODES.includes(value as string);
}

/** "GBP (Pound sterling)", for choices. */
export function currencyLabel(code: string): string {
    const name = CURRENCIES.find(([c]) => c === code)?.[1];
    return name ? `${code} (${name})` : code;
}

let base: string = DEFAULT_CURRENCY;

/**
 * The currency of totals and best prices. The UI sets it from the settings
 * (`setBaseCurrency`) before it shows them, so the calculations needn't
 * pass it around; components that show it re-render on the setting.
 */
export function baseCurrency(): string {
    return base;
}

export function setBaseCurrency(code: string): void {
    base = isCurrencyCode(code) ? code : DEFAULT_CURRENCY;
}
