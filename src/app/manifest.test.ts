import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Web app manifest (docs/08-PWA.md §41): the file must exist, parse as
 * JSON, and carry the fields installability and the app shell need.
 * The icon entry points at public/icon.svg, which must exist alongside
 * it. What this does NOT prove: installability in Chrome — that also
 * needs 192px and 512px PNG icons, which do not exist yet (see the
 * manifest notes in docs/deployment-runbook.md). No service worker is
 * asserted here because none exists.
 */

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);
const manifestPath = path.join(repoRoot, "public", "manifest.webmanifest");

function readManifest(): Record<string, unknown> {
  return JSON.parse(readFileSync(manifestPath, "utf8")) as Record<
    string,
    unknown
  >;
}

describe("web app manifest", () => {
  it("parses and names the app", () => {
    const manifest = readManifest();
    expect(manifest.name).toBe("gym-saas");
    expect(manifest.short_name).toBe("gym-saas");
  });

  it("starts at the app root in standalone display", () => {
    const manifest = readManifest();
    expect(manifest.start_url).toBe("/");
    expect(manifest.scope).toBe("/");
    expect(manifest.display).toBe("standalone");
  });

  it("uses the approved near-black theme and background colors", () => {
    const manifest = readManifest();
    expect(manifest.theme_color).toBe("#050505");
    expect(manifest.background_color).toBe("#050505");
  });

  it("references an icon file that exists", () => {
    const manifest = readManifest();
    const icons = manifest.icons as Array<{ src?: string }> | undefined;
    expect(Array.isArray(icons)).toBe(true);
    expect(icons?.length).toBeGreaterThan(0);
    for (const icon of icons ?? []) {
      expect(typeof icon.src).toBe("string");
      const iconPath = path.join(
        repoRoot,
        "public",
        (icon.src ?? "").replace(/^\//, ""),
      );
      expect(() => readFileSync(iconPath)).not.toThrow();
    }
  });
});
