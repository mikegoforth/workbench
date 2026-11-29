import { describe, expect, it } from "vitest";
import type { WorkEntry } from "@/lib/types";
import { activityAuthors, dayLabel, feedDays, localDay, matchesEntry } from "./activityFeed";

// Local times, so day boundaries hold in any time zone the tests run in.
const at = (y: number, m: number, d: number, h: number) => new Date(y, m - 1, d, h).toISOString();
const NOW = new Date(2026, 10, 29, 15);

const entry = (project: string, hash: string, when: string, extra: Partial<WorkEntry> = {}): WorkEntry => ({ project, hash, at: when, subject: `Commit ${hash}`, ...extra });

describe("feedDays", () => {
  it("groups by day, newest first, then by project with the latest commit leading", () => {
    const days = feedDays(
      [
        entry("web", "w1", at(2026, 11, 29, 9), { branch: "main" }),
        entry("api", "a1", at(2026, 11, 29, 11), { branch: "main" }),
        entry("web", "w2", at(2026, 11, 29, 14), { branch: "feat/x" }),
        entry("web", "w0", at(2026, 11, 28, 18), { branch: "main" }),
        entry("docs", "d0", at(2026, 11, 20, 10)),
      ],
      NOW
    );
    expect(days.map((d) => [d.label, d.commits])).toEqual([
      ["Today", 3],
      ["Yesterday", 1],
      [expect.stringMatching(/20/), 1],
    ]);
    expect(days[0].projects.map((p) => [p.project, p.commits.map((c) => c.hash)])).toEqual([
      ["web", ["w2", "w1"]],
      ["api", ["a1"]],
    ]);
    expect(days[0].projects[0].branches.sort()).toEqual(["feat/x", "main"]);
    expect(days[2].projects[0].branches).toEqual([]);
  });

  it("puts the branch with the most commits first", () => {
    const [day] = feedDays(
      [entry("web", "1", at(2026, 11, 29, 9), { branch: "b" }), entry("web", "2", at(2026, 11, 29, 10), { branch: "a" }), entry("web", "3", at(2026, 11, 29, 11), { branch: "b" })],
      NOW
    );
    expect(day.projects[0].branches).toEqual(["b", "a"]);
  });

  it("is empty for no commits", () => {
    expect(feedDays([], NOW)).toEqual([]);
  });
});

describe("dayLabel", () => {
  it("says Today and Yesterday, and a date otherwise, with the year only when it differs", () => {
    expect(dayLabel(localDay(at(2026, 11, 29, 1)), NOW)).toBe("Today");
    expect(dayLabel(localDay(at(2026, 11, 28, 23)), NOW)).toBe("Yesterday");
    expect(dayLabel("2026-11-20", NOW)).not.toMatch(/2026/);
    expect(dayLabel("2025-12-31", NOW)).toMatch(/2025/);
  });
});

describe("matchesEntry", () => {
  const e = entry("workbench", "a81830a", at(2026, 11, 29, 9), { subject: "Archive from any menu", branch: "feat/desktop", author: "Sam Lee" });
  it("finds a commit by message, project, branch, author or hash", () => {
    for (const q of ["archive", "WORKBENCH", "feat/desk", "sam", "a8183", "  "]) expect(matchesEntry(e, q)).toBe(true);
    expect(matchesEntry(e, "nothing")).toBe(false);
  });
});

describe("activityAuthors", () => {
  it("counts commits per author, most first, and marks yours", () => {
    const list = activityAuthors([
      entry("web", "1", at(2026, 11, 29, 9), { author: "Sam" }),
      entry("web", "2", at(2026, 11, 29, 9), { author: "Me", mine: true }),
      entry("api", "3", at(2026, 11, 29, 9), { author: "Me", mine: true }),
      entry("api", "4", at(2026, 11, 29, 9)),
    ]);
    expect(list).toEqual([
      { name: "Me", commits: 2, mine: true },
      { name: "Sam", commits: 1, mine: false },
    ]);
  });
});
