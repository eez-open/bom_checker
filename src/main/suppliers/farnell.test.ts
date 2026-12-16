import { describe, expect, it } from "vitest";
import { farnellLifecycle } from "../../shared/lifecycle";
import { fakeContext } from "./fake-context";
import { checkResponse, farnell, signature } from "./farnell";
import {
    AuthError,
    QuotaExceededError,
    SupplierError,
    ThrottledError
} from "./types";

// Shapes follow element14's Product Search API documentation
// (partner.element14.com) and its example product, sku 2675152.
const BAV99 = {
    sku: "2675152",
    displayName: "Small Signal Diode, Dual Series, 100 V, 215 mA, SOT-23",
    productStatus: "STOCKED",
    rohsStatusCode: "YES",
    packSize: 1,
    unitOfMeasure: "EACH (SUPPLIED ON CUT TAPE)",
    packageName: "Cut Tape",
    brandName: "MULTICOMP PRO",
    vendorName: "MULTICOMP PRO",
    translatedManufacturerPartNumber: "BAV99",
    translatedMinimumOrderQuality: 5,
    orderMultiples: "5",
    inv: 12040,
    stock: { level: 12040, status: 1 },
    prices: [
        { from: 100, to: 499, cost: 0.0249 },
        { from: 5, to: 99, cost: 0.0429 }
    ],
    releaseStatusCode: 4,
    isSpecialOrder: false,
    productURL: "https://si.farnell.com/multicomp-pro/bav99/dp/2675152",
    datasheets: [
        { type: "S", description: "Safety", url: "https://x.test/sds.pdf" },
        { type: "T", description: "Technical", url: "https://x.test/ds.pdf" }
    ]
};

const BAV99_REEL = {
    ...BAV99,
    sku: "2675153",
    translatedManufacturerPartNumber: "BAV99-REEL",
    packageName: "Reel",
    productStatus: "NO_LONGER_STOCKED",
    releaseStatusCode: 6
};

function answer(kind: "id" | "manuPartNum", products: unknown) {
    const key =
        kind === "id"
            ? "premierFarnellPartNumberReturn"
            : "manufacturerPartNumberSearchReturn";
    return {
        [key]: {
            numberOfResults: Array.isArray(products) ? products.length : 1,
            products
        }
    };
}

function response(status: number, body: unknown, headers = {}) {
    return {
        status,
        headers: new Headers(headers),
        text: typeof body === "string" ? body : JSON.stringify(body)
    };
}

describe("Farnell", () => {
    it("looks up an order code and maps the product to an offer", async () => {
        const context = fakeContext(
            "farnell",
            { apiKey: "farnell-key" },
            (_request, url) => {
                expect(url.pathname).toBe("/catalog/products");
                expect(url.searchParams.get("term")).toBe("id:2675152");
                return { body: answer("id", [BAV99]) };
            }
        );
        const outcomes = await farnell.lookup([" 2675152 "], context);
        const url = new URL(context.requests[0]!.url);
        expect(url.searchParams.get("storeInfo.id")).toBe("si.farnell.com");
        expect(url.searchParams.get("callInfo.apiKey")).toBe("farnell-key");
        expect(url.searchParams.get("callInfo.responseDataFormat")).toBe(
            "json"
        );
        expect(url.searchParams.get("resultsSettings.responseGroup")).toBe(
            "large"
        );
        expect(url.searchParams.has("userInfo.signature")).toBe(false);
        expect(outcomes.get("2675152")).toEqual({
            status: "found",
            matchedBy: "supplierPartNumber",
            offer: {
                supplierPartNumber: "2675152",
                manufacturer: "MULTICOMP PRO",
                manufacturerPartNumber: "BAV99",
                description:
                    "Small Signal Diode, Dual Series, 100 V, 215 mA, SOT-23",
                packaging: "Cut Tape",
                stockQty: 12040,
                moq: 5,
                orderMultiple: 5,
                priceBreaks: [
                    { qty: 5, unitPrice: 0.0429 },
                    { qty: 100, unitPrice: 0.0249 }
                ],
                priceKind: "list",
                currency: "EUR",
                lifecycle: "active",
                lifecycleRaw: "STOCKED",
                rohs: "RoHS compliant",
                productUrl:
                    "https://si.farnell.com/multicomp-pro/bav99/dp/2675152",
                datasheetUrl: "https://x.test/ds.pdf"
            }
        });
    });

    it("looks up manufacturer part numbers", async () => {
        const context = fakeContext("farnell", { apiKey: "k" }, (_r, url) => {
            expect(url.searchParams.get("term")).toBe("manuPartNum:BAV99");
            return { body: answer("manuPartNum", [BAV99_REEL, BAV99]) };
        });
        const outcomes = await farnell.lookup(["BAV99"], context);
        expect(outcomes.get("BAV99")).toMatchObject({
            status: "found",
            matchedBy: "mpn",
            offer: { supplierPartNumber: "2675152" }
        });
    });

    it("takes a single product that isn't in a list", async () => {
        const context = fakeContext("farnell", { apiKey: "k" }, () => ({
            body: answer("manuPartNum", BAV99_REEL)
        }));
        const outcomes = await farnell.lookup(["BAV99-REEL"], context);
        expect(outcomes.get("BAV99-REEL")).toMatchObject({
            status: "found",
            offer: {
                supplierPartNumber: "2675153",
                packaging: "Reel",
                lifecycle: "eol"
            }
        });
    });

    it("searches manufacturer part numbers when an order code isn't one", async () => {
        const terms: string[] = [];
        const context = fakeContext("farnell", { apiKey: "k" }, (_r, url) => {
            const term = url.searchParams.get("term")!;
            terms.push(term);
            return term.startsWith("id:")
                ? { body: answer("id", []) }
                : {
                      body: answer("manuPartNum", [
                          {
                              ...BAV99,
                              translatedManufacturerPartNumber: "1234567"
                          }
                      ])
                  };
        });
        const outcomes = await farnell.lookup(["1234567"], context);
        expect(terms).toEqual(["id:1234567", "manuPartNum:1234567"]);
        expect(outcomes.get("1234567")).toMatchObject({
            status: "found",
            matchedBy: "mpn"
        });
    });

    it("tries a Newark order code as one after its manufacturer part number search", async () => {
        const terms: string[] = [];
        const context = fakeContext("farnell", { apiKey: "k" }, (_r, url) => {
            const term = url.searchParams.get("term")!;
            terms.push(term);
            return term.startsWith("id:")
                ? { body: answer("id", [{ ...BAV99, sku: "94AC1234" }]) }
                : { body: answer("manuPartNum", []) };
        });
        const outcomes = await farnell.lookup(["94AC1234"], context);
        expect(terms).toEqual(["manuPartNum:94AC1234", "id:94AC1234"]);
        expect(outcomes.get("94AC1234")).toMatchObject({
            status: "found",
            matchedBy: "supplierPartNumber"
        });
    });

    it("offers what a search found when no product has the number as written", async () => {
        const context = fakeContext("farnell", { apiKey: "k" }, () => ({
            body: answer("manuPartNum", [BAV99, BAV99_REEL])
        }));
        const outcomes = await farnell.lookup(["BAV9"], context);
        expect(outcomes.get("BAV9")).toMatchObject({
            status: "ambiguous",
            candidates: [
                { supplierPartNumber: "2675152" },
                { supplierPartNumber: "2675153" }
            ]
        });
    });

    it("reports part numbers nothing was found for", async () => {
        const context = fakeContext("farnell", { apiKey: "k" }, () => ({
            body: { manufacturerPartNumberSearchReturn: { numberOfResults: 0 } }
        }));
        const outcomes = await farnell.lookup(["NOPE-1"], context);
        expect(outcomes.get("NOPE-1")).toEqual({ status: "notFound" });
    });

    it("asks the chosen store, in its currency", async () => {
        const context = fakeContext("farnell", { apiKey: "k" }, () => ({
            body: answer("id", [BAV99])
        }));
        context.config.store = "uk.farnell.com";
        const outcomes = await farnell.lookup(["2675152"], context);
        expect(
            new URL(context.requests[0]!.url).searchParams.get("storeInfo.id")
        ).toBe("uk.farnell.com");
        expect(outcomes.get("2675152")).toMatchObject({
            offer: { currency: "GBP" }
        });
    });

    it("links to a search of the store when a product has no address", async () => {
        const context = fakeContext("farnell", { apiKey: "k" }, () => ({
            body: answer("id", [{ ...BAV99, productURL: null }])
        }));
        const outcomes = await farnell.lookup(["2675152"], context);
        expect(outcomes.get("2675152")).toMatchObject({
            offer: {
                productUrl: "https://si.farnell.com/w/search?st=2675152"
            }
        });
    });

    it("signs requests for contract prices", async () => {
        const context = fakeContext(
            "farnell",
            { apiKey: "k", customerId: "C-42", secretKey: "secret-key" },
            () => ({ body: answer("id", [BAV99]) })
        );
        const outcomes = await farnell.lookup(["2675152"], context);
        const url = new URL(context.requests[0]!.url);
        const timestamp = url.searchParams.get("userInfo.timestamp")!;
        expect(timestamp).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}$/);
        expect(url.searchParams.get("userInfo.customerId")).toBe("C-42");
        expect(url.searchParams.get("userInfo.signature")).toBe(
            signature(
                "searchByPremierFarnellPartNumber",
                timestamp,
                "secret-key"
            )
        );
        // The secret key itself is never sent.
        expect(context.requests[0]!.url).not.toContain("secret-key");
        expect(outcomes.get("2675152")).toMatchObject({
            offer: { priceKind: "account" }
        });
    });

    it("computes the signature as element14 describes it", () => {
        // Base64 of HMAC-SHA1(secret key, operation name + timestamp),
        // computed independently with Python's hmac module.
        expect(
            signature(
                "searchByPremierFarnellPartNumber",
                "2026-12-16T10:20:30.123",
                "secret-key"
            )
        ).toBe("Mo/0nsWY2tdMjLXEqDvb+FEPKvo=");
    });

    it("tells refusals of the API gateway apart", () => {
        expect(() =>
            checkResponse(response(403, "<h1>Developer Inactive</h1>"), "id")
        ).toThrow(AuthError);
        expect(() => checkResponse(response(401, ""), "id")).toThrow(AuthError);
        const throttled = (() => {
            try {
                checkResponse(
                    response(403, "<h1>Developer Over Qps</h1>", {
                        "X-Mashery-Error-Code": "ERR_403_DEVELOPER_OVER_QPS"
                    }),
                    "id"
                );
            } catch (error) {
                return error;
            }
        })();
        expect(throttled).toBeInstanceOf(ThrottledError);
        expect((throttled as ThrottledError).retryAfterMs).toBe(1000);
        expect(() =>
            checkResponse(response(403, "<h1>Developer Over Rate</h1>"), "id")
        ).toThrow(QuotaExceededError);
        expect(() =>
            checkResponse(response(429, "", { "Retry-After": "3" }), "id")
        ).toThrow(ThrottledError);
    });

    it("reads the API's faults", () => {
        const fault = (code: string, text: string) =>
            response(500, {
                Fault: {
                    faultcode: "soapenv:Server",
                    faultstring: text,
                    detail: {
                        searchException: {
                            exceptionCode: code,
                            exceptionMessage: text
                        }
                    }
                }
            });
        expect(checkResponse(fault("200001", "SKUs not valid"), "id")).toEqual(
            []
        );
        expect(
            checkResponse(
                fault("200004", "Manufacturer Part Number not valid"),
                "manuPartNum"
            )
        ).toEqual([]);
        expect(() =>
            checkResponse(fault("100004", "Invalid Customer Details"), "id")
        ).toThrow(AuthError);
        expect(() =>
            checkResponse(fault("100007", "Invalid Locale"), "id")
        ).toThrow(AuthError);
        expect(() =>
            checkResponse(fault("999999", "Something else"), "id")
        ).toThrow(SupplierError);
    });

    it("rejects unexpected answers", () => {
        expect(() => checkResponse(response(200, "<html>"), "id")).toThrow(
            SupplierError
        );
        expect(() =>
            checkResponse(response(200, { somethingElse: {} }), "id")
        ).toThrow(SupplierError);
        expect(() => checkResponse(response(502, ""), "id")).toThrow(
            SupplierError
        );
    });

    it("doesn't take product texts for refusals", () => {
        const products = checkResponse(
            response(
                200,
                answer("id", [
                    { ...BAV99, displayName: "Fuse, over rated current" }
                ])
            ),
            "id"
        );
        expect(products).toHaveLength(1);
    });
});

describe("farnellLifecycle", () => {
    it("takes the most severe of the status, release status and special order", () => {
        expect(farnellLifecycle("STOCKED", 4, false)).toBe("active");
        expect(farnellLifecycle("DIRECT_SHIP", 2, false)).toBe("active");
        expect(farnellLifecycle(null, 1, false)).toBe("new");
        expect(farnellLifecycle("STOCKED", 6, false)).toBe("eol");
        expect(farnellLifecycle("NO_LONGER_STOCKED", null, false)).toBe("eol");
        expect(farnellLifecycle("NO_LONGER_MANUFACTURED", 4, false)).toBe(
            "obsolete"
        );
        expect(farnellLifecycle("STOCKED", 7, false)).toBe("obsolete");
        expect(farnellLifecycle("STOCKED", 4, true)).toBe("special-order");
        expect(farnellLifecycle("SOMETHING_NEW", null, false)).toBeNull();
    });
});
