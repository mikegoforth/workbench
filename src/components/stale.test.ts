import { describe, expect, it } from "vitest";
import type { Item } from "./model";
import { staleProjects } from "./stale";

const NOW = Date.parse("2026-11-29T12:00:00Z");
const daysAgo = (n: number) => new Date(NOW - n * 86_400_000).toISOString();
const item = (name: string, over: { lastCommitDate?: string; hidden?: boolean; isGitRepo?: boolean; running?: boolean } = {}) =>
  ({
    project: { name, path: `/p/${name}`, isGitRepo: over.isGitRepo ?? true, lastCommitDate: "lastCommitDate" in over ? over.lastCommitDate : daysAgo(200), hidden: over.hidden },
    state: { bay: over.running ? "running" : "quiet" },
  }) as unknown as Item;

describe("staleProjects", () => {
  it("lists git projects with no commit in 3 months, oldest first", () => {
    const items = [item("recent", { lastCommitDate: daysAgo(10) }), item("old", { lastCommitDate: daysAgo(100) }), item("older", { lastCommitDate: daysAgo(400) })];
    expect(staleProjects(items, [], NOW).map((i) => i.project.name)).toEqual(["older", "old"]);
  });

  it("leaves out hidden, running, non-git and undated projects", () => {
    const items = [item("hidden", { hidden: true }), item("running", { running: true }), item("folder", { isGitRepo: false }), item("new-repo", { lastCommitDate: undefined }), item("stale")];
    expect(staleProjects(items, [], NOW).map((i) => i.project.name)).toEqual(["stale"]);
  });

  it("leaves out a project opened here lately, but not one opened long ago", () => {
    const items = [item("opened"), item("opened-long-ago")];
    const recent = [
      { name: "opened", at: daysAgo(5) },
      { name: "opened-long-ago", at: daysAgo(120) },
    ];
    expect(staleProjects(items, recent, NOW).map((i) => i.project.name)).toEqual(["opened-long-ago"]);
  });
});
