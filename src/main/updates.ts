// Help → About → Check for Updates (#92): asks GitHub for the latest
// release of the app and compares its version with this one. Drafts and
// pre-releases aren't "latest", so only published releases are offered.

import { z } from "zod";

export const RELEASES_URL = "https://github.com/eez-open/bom_checker/releases";
const LATEST_RELEASE_API =
    "https://api.github.com/repos/eez-open/bom_checker/releases/latest";

const releaseSchema = z.looseObject({
    tag_name: z.string(),
    html_url: z.string(),
    name: z.string().nullish()
});

export type UpdateCheck =
    | { kind: "newer"; version: string; url: string }
    | { kind: "latest"; version: string }
    | { kind: "error"; message: string };

/** "v0.16.0" or "0.16.0" as numbers; null when it isn't a version. */
function versionParts(version: string): number[] | null {
    const match = /^v?(\d+)\.(\d+)\.(\d+)/.exec(version.trim());
    return match ? match.slice(1).map(Number) : null;
}

/** Below 0 when `a` is older than `b`, 0 when they're the same. */
export function compareVersions(a: string, b: string): number {
    const left = versionParts(a) ?? [0, 0, 0];
    const right = versionParts(b) ?? [0, 0, 0];
    for (let i = 0; i < 3; i++) {
        const difference = left[i]! - right[i]!;
        if (difference !== 0) {
            return difference;
        }
    }
    return 0;
}

/** Whether a newer version than `current` has been released. */
export async function checkForUpdate(
    current: string,
    fetchFn: typeof fetch = globalThis.fetch
): Promise<UpdateCheck> {
    let response: Response;
    try {
        response = await fetchFn(LATEST_RELEASE_API, {
            headers: {
                Accept: "application/vnd.github+json",
                // GitHub's API wants a User-Agent.
                "User-Agent": "EEZ-BOM-checker"
            },
            signal: AbortSignal.timeout(15_000)
        });
    } catch (error) {
        return {
            kind: "error",
            message: `GitHub can't be reached: ${error instanceof Error ? error.message : String(error)}`
        };
    }
    if (response.status === 404) {
        // No release has been published yet.
        return { kind: "latest", version: current };
    }
    if (!response.ok) {
        return {
            kind: "error",
            message: `GitHub answered with HTTP ${response.status}.`
        };
    }
    const release = releaseSchema.safeParse(
        await response.json().catch(() => null)
    );
    if (!release.success || !versionParts(release.data.tag_name)) {
        return { kind: "error", message: "Unexpected answer from GitHub." };
    }
    const version = release.data.tag_name.replace(/^v/, "");
    const url = release.data.html_url.startsWith(`${RELEASES_URL}/`)
        ? release.data.html_url
        : RELEASES_URL;
    return compareVersions(version, current) > 0
        ? { kind: "newer", version, url }
        : { kind: "latest", version: current };
}
