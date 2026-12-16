// Farnell, Newark and element14 (#101): element14's Product Search API
// (REST), one part number per lookup. The store chosen in Settings
// (storeInfo.id, e.g. de.farnell.com) decides the prices' currency, which
// the answers don't name. Farnell order codes are looked up as such
// (term id:…), anything else as a manufacturer part number
// (manuPartNum:…). With a customer ID and its secret key, requests are
// signed for the account's contract prices.
// https://partner.element14.com/Search_API

import { createHmac } from "node:crypto";
import { z } from "zod";
import { farnellLifecycle } from "../../shared/lifecycle";
import {
    partNumberKey,
    type LookupOutcome,
    type SupplierOffer
} from "../../shared/model";
import { farnellStore } from "../../shared/supplier-config";
import { retryAfterMs, type HttpResponse } from "../collection/http";
import { matchOutcome, sortBreaks, toInteger } from "./matching";
import {
    AuthError,
    QuotaExceededError,
    SupplierError,
    ThrottledError,
    type SupplierContext,
    type SupplierPlugin
} from "./types";

const DEFAULT_URL = "https://api.element14.com";
const SEARCH_PATH = "/catalog/products";

/** Manufacturer part number searches return up to this many products. */
const SEARCH_LIMIT = 20;
/** Farnell's order codes are digits, e.g. 2675152; Newark's start with
 *  digits and letters, e.g. 01J2054 or 94AC1234. */
const FARNELL_CODE = /^\d{5,8}$/;
const NEWARK_CODE = /^\d{1,2}[A-Z]{1,2}\d{3,5}$/i;

const numberOrText = z.union([z.number(), z.string()]).nullish();

const productSchema = z.looseObject({
    sku: z.string().nullish(),
    displayName: z.string().nullish(),
    productStatus: z.string().nullish(),
    rohsStatusCode: z.string().nullish(),
    packSize: numberOrText,
    unitOfMeasure: z.string().nullish(),
    packageName: z.string().nullish(),
    brandName: z.string().nullish(),
    vendorName: z.string().nullish(),
    translatedManufacturerPartNumber: z.string().nullish(),
    translatedMinimumOrderQuality: numberOrText,
    orderMultiples: numberOrText,
    inv: numberOrText,
    stock: z.looseObject({ level: numberOrText }).nullish(),
    prices: z
        .array(
            z.looseObject({
                from: numberOrText,
                to: numberOrText,
                cost: numberOrText
            })
        )
        .nullish(),
    releaseStatusCode: numberOrText,
    isSpecialOrder: z.boolean().nullish(),
    comingSoon: z.boolean().nullish(),
    productURL: z.string().nullish(),
    datasheets: z
        .array(
            z.looseObject({
                type: z.string().nullish(),
                url: z.string().nullish()
            })
        )
        .nullish()
});

type FarnellProduct = z.infer<typeof productSchema>;

/** What each kind of search is called, in its answer and in the signature
 *  for contract prices. */
const SEARCHES = {
    id: {
        answer: "premierFarnellPartNumberReturn",
        operation: "searchByPremierFarnellPartNumber"
    },
    manuPartNum: {
        answer: "manufacturerPartNumberSearchReturn",
        operation: "searchByManufacturerPartNumber"
    }
} as const;

export type SearchKind = keyof typeof SEARCHES;

const returnSchema = z.looseObject({
    numberOfResults: numberOrText,
    // A list; a single product may come as an object.
    products: z.union([z.array(z.unknown()), z.unknown()]).nullish()
});

export const farnell: SupplierPlugin = {
    id: "farnell",
    batchSize: 1,
    requestsPerBatch: 1,
    requiredSecrets: ["apiKey"],
    // Multicomp Pro BAV99, the product of element14's own example.
    testPartNumber: "2675152",

    async lookup(partNumbers, context) {
        const outcomes = new Map<string, LookupOutcome>();
        for (const partNumber of partNumbers) {
            outcomes.set(
                partNumberKey(partNumber),
                await lookupOne(partNumber.trim(), context)
            );
        }
        return outcomes;
    }
};

async function lookupOne(
    partNumber: string,
    context: SupplierContext
): Promise<LookupOutcome> {
    const order: SearchKind[] = FARNELL_CODE.test(partNumber)
        ? ["id", "manuPartNum"]
        : NEWARK_CODE.test(partNumber)
          ? ["manuPartNum", "id"]
          : ["manuPartNum"];
    let outcome: LookupOutcome = { status: "notFound" };
    for (const kind of order) {
        const products = await search(context, kind, partNumber);
        outcome = matchOutcome(
            partNumber,
            products.map(product => toOffer(product, context)),
            // Products a manufacturer part number search found, but none
            // with that number as written, are offered to choose from.
            { askWhenUnsure: kind === "manuPartNum" }
        );
        if (outcome.status !== "notFound") {
            return outcome;
        }
    }
    return outcome;
}

async function search(
    context: SupplierContext,
    kind: SearchKind,
    term: string
): Promise<FarnellProduct[]> {
    const params = new URLSearchParams({
        versionNumber: "1.5",
        term: `${kind}:${term}`,
        "storeInfo.id": farnellStore(context.config).id,
        "resultsSettings.offset": "0",
        "resultsSettings.numberOfResults": String(SEARCH_LIMIT),
        "resultsSettings.refinements.filters": "",
        "resultsSettings.responseGroup": "large",
        "callInfo.omitXmlSchema": "false",
        "callInfo.responseDataFormat": "json",
        "callInfo.apiKey": context.secrets.apiKey ?? ""
    });
    const { customerId, secretKey } = context.secrets;
    if (customerId && secretKey) {
        const timestamp = new Date().toISOString().slice(0, 23);
        params.set("userInfo.customerId", customerId);
        params.set("userInfo.timestamp", timestamp);
        params.set(
            "userInfo.signature",
            signature(SEARCHES[kind].operation, timestamp, secretKey)
        );
    }
    const response = await context.http.request({
        method: "GET",
        url: `${context.baseUrl(DEFAULT_URL)}${SEARCH_PATH}?${params.toString()}`,
        headers: { Accept: "application/json" }
    });
    return checkResponse(response, kind);
}

/**
 * The signature of a request for contract prices: HMAC-SHA1 of the
 * operation's name followed by the timestamp, with the customer's secret
 * key, in Base64. Exported for tests.
 */
export function signature(
    operation: string,
    timestamp: string,
    secretKey: string
): string {
    return createHmac("sha1", secretKey)
        .update(operation + timestamp, "utf8")
        .digest("base64");
}

/**
 * The products of an answer; none when the part number isn't known.
 * element14's API runs behind a gateway that refuses with HTTP 403 and a
 * text such as "Developer Inactive", "Developer Over Qps" or "Developer
 * Over Rate"; the API's own errors come as a fault with a code, e.g.
 * 200001 (SKUs not valid) or 100004 (invalid customer details). Exported
 * for tests.
 */
export function checkResponse(
    response: Pick<HttpResponse, "status" | "headers" | "text">,
    kind: SearchKind
): FarnellProduct[] {
    const { status, headers, text } = response;
    // Only refusals are searched for the gateway's texts; a product's
    // description could hold them.
    const refusal =
        status === 403
            ? `${headers.get("x-mashery-error-code") ?? ""} ${text}`
            : "";
    if (status === 429 || /over[ _]?qps/i.test(refusal)) {
        throw new ThrottledError(
            "Too many requests per second.",
            retryAfterMs(headers) ?? 1000
        );
    }
    if (/over[ _]?rate/i.test(refusal)) {
        throw new QuotaExceededError(
            "Farnell's daily request limit is reached."
        );
    }
    if (status === 401 || status === 403) {
        throw new AuthError(
            `Farnell refused the API key (HTTP ${status}${/inactive/i.test(refusal) ? ": the key isn't active" : ""}). ` +
                "Check it in Settings; keys are on partner.element14.com."
        );
    }
    let body: unknown = null;
    try {
        body = JSON.parse(text);
    } catch {
        // Not JSON: an unexpected answer, unless its status explains it.
    }
    const fault = faultOf(body);
    if (fault) {
        if (/\b(200001|200004)\b/.test(fault)) {
            return [];
        }
        if (/\b1000\d\d\b/.test(fault)) {
            throw new AuthError(
                `Farnell refused the contract-price signature: ${fault}. ` +
                    "Check the customer ID and secret key in Settings, and that this computer's clock is right."
            );
        }
        throw new SupplierError(`Farnell: ${fault}`);
    }
    if (status !== 200 || typeof body !== "object" || body === null) {
        throw new SupplierError(
            `Unexpected answer from Farnell (HTTP ${status}).`
        );
    }
    const answer = returnSchema.safeParse(
        (body as Record<string, unknown>)[SEARCHES[kind].answer]
    );
    if (!answer.success) {
        throw new SupplierError("Unexpected answer from Farnell.");
    }
    const { products } = answer.data;
    const list = Array.isArray(products)
        ? products
        : products
          ? [products]
          : [];
    return list.flatMap(product => {
        const parsed = productSchema.safeParse(product);
        return parsed.success && parsed.data.sku ? [parsed.data] : [];
    });
}

/** The text of an error the API reports instead of results, if any. */
function faultOf(body: unknown): string | null {
    if (typeof body !== "object" || body === null) {
        return null;
    }
    const record = body as Record<string, unknown>;
    const fault = record.Fault ?? record.fault ?? record.error;
    if (fault === undefined) {
        return null;
    }
    const texts: string[] = [];
    const collect = (value: unknown) => {
        if (typeof value === "string" || typeof value === "number") {
            texts.push(String(value));
        } else if (typeof value === "object" && value !== null) {
            Object.values(value).forEach(collect);
        }
    };
    collect(fault);
    return texts.join(" ").trim() || "an error";
}

function toOffer(
    product: FarnellProduct,
    context: SupplierContext
): SupplierOffer {
    const store = farnellStore(context.config);
    const priceBreaks = sortBreaks(
        (product.prices ?? []).flatMap(price => {
            const qty = toInteger(price.from);
            const unitPrice = Number(price.cost);
            return qty && Number.isFinite(unitPrice) && unitPrice > 0
                ? [{ qty, unitPrice }]
                : [];
        })
    );
    const datasheet =
        product.datasheets?.find(sheet => sheet.type === "T" && sheet.url) ??
        product.datasheets?.find(sheet => sheet.url);
    const signed = Boolean(
        context.secrets.customerId && context.secrets.secretKey
    );
    const releaseStatus = toInteger(product.releaseStatusCode);
    return {
        supplierPartNumber: product.sku ?? "",
        manufacturer: product.brandName || product.vendorName || "",
        manufacturerPartNumber: product.translatedManufacturerPartNumber ?? "",
        description: product.displayName ?? "",
        packaging: product.packageName || product.unitOfMeasure || undefined,
        stockQty:
            toInteger(product.inv) ?? toInteger(product.stock?.level) ?? 0,
        moq: toInteger(product.translatedMinimumOrderQuality) || 1,
        orderMultiple: toInteger(product.orderMultiples) || 1,
        priceBreaks,
        // Contract prices with a signed request; Farnell doesn't say
        // whether the account has any.
        priceKind: signed ? "account" : "list",
        currency: store.currency,
        lifecycle: farnellLifecycle(
            product.productStatus,
            releaseStatus,
            product.isSpecialOrder === true
        ),
        lifecycleRaw: product.productStatus ?? null,
        rohs: rohsText(product.rohsStatusCode),
        productUrl:
            product.productURL ||
            `https://${store.id}/w/search?st=${encodeURIComponent(product.sku ?? "")}`,
        datasheetUrl: datasheet?.url || undefined
    };
}

function rohsText(code: string | null | undefined): string | null {
    switch (code?.trim().toUpperCase()) {
        case undefined:
        case "":
        case "NA":
            return null;
        case "YES":
            return "RoHS compliant";
        case "NO":
            return "Not RoHS compliant";
        default:
            return code!.trim();
    }
}
