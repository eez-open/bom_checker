import { describe, expect, it } from "vitest";
import { checkForUpdate, compareVersions, RELEASES_URL } from "./updates";

function answer(status: number, body: unknown): typeof fetch {
    return () =>
        Promise.resolve(
            new Response(JSON.stringify(body), {
                status,
                headers: { "Content-Type": "application/json" }
            })
        );
}

describe("checking for updates (#92)", () => {
    it("compares versions by number", () => {
        expect(compareVersions("0.16.0", "0.15.0")).toBeGreaterThan(0);
        expect(compareVersions("v0.10.0", "0.9.3")).toBeGreaterThan(0);
        expect(compareVersions("1.0.0", "1.0.0")).toBe(0);
        expect(compareVersions("0.15.2", "0.16.0")).toBeLessThan(0);
    });

    it("offers a newer release with its page", async () => {
        const url = `${RELEASES_URL}/tag/v0.16.0`;
        expect(
            await checkForUpdate(
                "0.15.0",
                answer(200, { tag_name: "v0.16.0", html_url: url })
            )
        ).toEqual({ kind: "newer", version: "0.16.0", url });
    });

    it("says when this is the latest version", async () => {
        const release = {
            tag_name: "v0.15.0",
            html_url: `${RELEASES_URL}/tag/v0.15.0`
        };
        expect(await checkForUpdate("0.15.0", answer(200, release))).toEqual({
            kind: "latest",
            version: "0.15.0"
        });
        // A development build newer than any release.
        expect(await checkForUpdate("0.16.0", answer(200, release))).toEqual({
            kind: "latest",
            version: "0.16.0"
        });
    });

    it("links only to the app's own releases", async () => {
        const result = await checkForUpdate(
            "0.15.0",
            answer(200, {
                tag_name: "v0.16.0",
                html_url: "https://example.com/v0.16.0"
            })
        );
        expect(result).toMatchObject({ kind: "newer", url: RELEASES_URL });
    });

    it("reports what went wrong", async () => {
        expect(
            await checkForUpdate("0.15.0", answer(403, { message: "rate" }))
        ).toEqual({ kind: "error", message: "GitHub answered with HTTP 403." });
        expect(
            await checkForUpdate("0.15.0", () =>
                Promise.reject(new Error("offline"))
            )
        ).toEqual({
            kind: "error",
            message: "GitHub can't be reached: offline"
        });
    });
});
