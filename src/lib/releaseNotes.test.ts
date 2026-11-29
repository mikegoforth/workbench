import fs from "fs";
import path from "path";
import { describe, expect, it, vi } from "vitest";
import { compareVersions, formatReleaseDate, RELEASES, releaseUrl, releasesUpTo } from "./releaseNotes";

const packageVersion: string = JSON.parse(fs.readFileSync(path.join(process.cwd(), "package.json"), "utf-8")).version;

describe("RELEASES", () => {
  // Bumping the version without notes fails here, so What's new never shows an empty release.
  it("has dated notes for the version in package.json", () => {
    const current = RELEASES.find((r) => r.version === packageVersion);
    expect(current, `no release notes for ${packageVersion}`).toBeDefined();
    expect(current?.date, `set the release date for ${packageVersion}`).toBeDefined();
  });

  // What's new and the update dialog lead with them, so a release PR has to write them.
  it("has highlights for the version in package.json", () => {
    expect(RELEASES.find((r) => r.version === packageVersion)?.highlights?.length, `write highlights for ${packageVersion}`).toBeGreaterThan(0);
  });

  it.each(RELEASES.filter((r) => r.highlights))("keeps $version's highlights brief: a short name and one sentence", ({ highlights }) => {
    expect(highlights!.length).toBeGreaterThan(0);
    expect(highlights!.length).toBeLessThanOrEqual(5);
    for (const { title, text } of highlights!) {
      expect(title.length, title).toBeGreaterThan(0);
      expect(title.length, title).toBeLessThanOrEqual(32);
      expect(title, "no full stop in a name").not.toMatch(/\.$/);
      expect(text.length, text).toBeLessThanOrEqual(90);
      expect(text, "one sentence, ending in a full stop").toMatch(/^[^.]+(\.[^\s.][^.]*)*\.$/);
    }
  });

  it("links each version to its GitHub release", () => {
    expect(releaseUrl("1.0.0")).toBe("https://github.com/mikegoforth/workbench/releases/tag/v1.0.0");
  });

  it("dates every released version", () => {
    for (const r of releasesUpTo(packageVersion)) expect(r.date, r.version).toBeDefined();
  });

  it("is newest first, with no duplicates", () => {
    for (let i = 1; i < RELEASES.length; i++) {
      expect(compareVersions(RELEASES[i - 1].version, RELEASES[i].version), `${RELEASES[i - 1].version} before ${RELEASES[i].version}`).toBeGreaterThan(0);
    }
  });

  it.each(RELEASES)("$version is well-formed", (release) => {
    expect(release.version).toMatch(/^\d+\.\d+\.\d+$/);
    if (release.date) {
      expect(release.date).toMatch(/^\d{4}-\d\d-\d\d$/);
      expect(Number.isNaN(Date.parse(release.date))).toBe(false);
    }
    expect(release.changes.length).toBeGreaterThan(0);
    for (const change of release.changes) {
      expect(["new", "changed", "fixed", "security"]).toContain(change.kind);
      // Full sentences for people, not commit subjects (the product name stays lowercase).
      expect(change.text).toMatch(/^([A-Z]|workbench\b).*\.$/);
    }
  });
});

describe("APP_VERSION", () => {
  it("comes from the build's WORKBENCH_VERSION", async () => {
    vi.stubEnv("WORKBENCH_VERSION", "9.9.9");
    vi.resetModules();
    expect((await import("./releaseNotes")).APP_VERSION).toBe("9.9.9");
  });

  it("falls back when it isn't set (tests, tools)", async () => {
    vi.stubEnv("WORKBENCH_VERSION", undefined);
    vi.resetModules();
    expect((await import("./releaseNotes")).APP_VERSION).toBe("0.0.0");
  });
});

describe("compareVersions and releasesUpTo", () => {
  it.each([
    ["0.1.10", "0.1.9", 1],
    ["0.2.0", "0.1.99", 1],
    ["1.0.0", "1.0.0", 0],
    ["0.1.1", "0.1.2", -1],
    ["1.0", "1.0.0", 0],
  ])("%s vs %s", (a, b, sign) => {
    expect(Math.sign(compareVersions(a, b))).toBe(sign);
  });

  it("hides notes for versions newer than the one running", () => {
    const shown = releasesUpTo("0.1.1").map((r) => r.version);
    expect(shown).toContain("0.1.1");
    expect(shown.every((v) => compareVersions(v, "0.1.1") <= 0)).toBe(true);
    expect(releasesUpTo("0.0.1")).toEqual([]);
  });
});

describe("formatReleaseDate", () => {
  it("shows the calendar day in any time zone", () => {
    expect(formatReleaseDate("2026-11-09")).toBe("Nov 9, 2026");
    expect(formatReleaseDate("2027-01-01")).toBe("Jan 1, 2027");
  });
});
