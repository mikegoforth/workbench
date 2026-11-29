import { describe, expect, it } from "vitest";
import { compareStrips, leftRunning, nextSteps, staleParks, stripState } from "./attention";
import { projectStatus } from "./status";
import type { ContainerProblem, OverviewEntry, ProjectInfo } from "./types";

const project = (over: Partial<ProjectInfo> = {}): ProjectInfo => ({ name: "alpha", path: "/p/alpha", isGitRepo: true, ...over });

const entry = (github: Partial<NonNullable<OverviewEntry["github"]>> | null, warnings: OverviewEntry["warnings"] = []) =>
  ({
    warnings,
    github: github && { ci: null, ciUrl: null, openPullRequests: 0, reviewRequested: 0, ...github },
  }) as OverviewEntry;

const container = (service: string, kind: ContainerProblem["kind"] = "exited"): ContainerProblem => ({
  stack: "app",
  service,
  kind,
  exitCode: kind === "exited" ? 1 : null,
});

describe("stripState", () => {
  it("puts a clean, idle project in Quiet", () => {
    const s = stripState(project(), undefined, false);
    expect(s).toEqual({ bay: "quiet", paper: "quiet", reasons: [], fingerprint: "", parked: false });
    expect(projectStatus(s)).toMatchObject({ label: "Idle", tone: "neutral" });
  });

  it("puts a running project in Running", () => {
    const s = stripState(project(), undefined, true);
    expect(s).toMatchObject({ bay: "running", paper: "run" });
    expect(projectStatus(s).label).toBe("Running");
  });

  it("flags failing CI as no-go, linking to the checks", () => {
    const s = stripState(project(), entry({ ci: "FAILURE", ciUrl: "https://ci/1" }), false);
    expect(s).toMatchObject({ bay: "needs", paper: "nogo" });
    expect(s.reasons).toEqual([{ id: "ci", severity: "nogo", label: "CI failing", action: { kind: "link", href: "https://ci/1", label: "Checks" } }]);
    expect(projectStatus(s)).toMatchObject({ label: "Failing", tone: "bad" });
  });

  it("counts merge conflicts", () => {
    const files = [
      { path: "a", index: "U", workingDir: "U" },
      { path: "b", index: "A", workingDir: "A" },
      { path: "c", index: "D", workingDir: "D" },
      { path: "d", index: "M", workingDir: " " },
    ];
    const s = stripState(project({ files }), undefined, false);
    expect(s.reasons).toContainEqual({ id: "conflict", severity: "nogo", label: "3 merge conflicts" });
  });

  it("names up to two failing containers, then counts them", () => {
    const two = stripState(project(), undefined, true, [container("db", "unhealthy"), container("api", "oom")]);
    expect(two.reasons.map((r) => r.label)).toEqual(["db unhealthy", "api out of memory"]);
    const three = stripState(project(), undefined, true, [container("a"), container("b", "restarting"), container("c")]);
    expect(three.reasons).toEqual([{ id: "containers", severity: "nogo", label: "3 containers failing", action: { kind: "logs" } }]);
    // A failing container outranks Running.
    expect(projectStatus(three).label).toBe("Failing");
  });

  it("holds for review requests, commits behind and unpushed work", () => {
    const s = stripState(
      project({ repoUrl: "https://github.com/o/alpha", aheadBehind: { ahead: 1, behind: 2 } }),
      entry({ reviewRequested: 2 }),
      false
    );
    expect(s).toMatchObject({ bay: "needs", paper: "hold" });
    expect(s.reasons.map((r) => r.label)).toEqual(["2 reviews requested", "1 commit to push, 2 to pull · needs a rebase"]);
    expect(s.reasons[0].action).toMatchObject({ kind: "link", label: "Review" });
    expect(s.reasons[1].action).toEqual({ kind: "rebase" });
    expect(projectStatus(s)).toMatchObject({ label: "Attention", tone: "warn" });
  });

  it("prints notes without pulling the strip into Needs you", () => {
    const s = stripState(project({ uncommittedChanges: 2, untrackedFiles: 1 }), entry(null, [{ id: "deps", title: "Dependencies not installed" }]), false);
    expect(s.bay).toBe("quiet");
    expect(s.reasons.map((r) => r.label)).toEqual(["3 changed files", "Dependencies not installed"]);
    expect(s.fingerprint).toBe("");
  });

  it("keeps a parked strip in Quiet until its conditions change", () => {
    const behind = project({ aheadBehind: { ahead: 0, behind: 2 } });
    const { fingerprint } = stripState(behind, undefined, false);
    expect(fingerprint).toBe("behind:2 commits to pull");

    const parked = stripState({ ...behind, parkedFingerprint: fingerprint }, undefined, false);
    expect(parked).toMatchObject({ bay: "quiet", paper: "hold", parked: true });
    expect(projectStatus(parked).label).toBe("Parked");

    const changed = stripState({ ...behind, aheadBehind: { ahead: 0, behind: 3 }, parkedFingerprint: fingerprint }, undefined, false);
    expect(changed).toMatchObject({ bay: "needs", parked: false });
  });

  it("prints hidden projects on hidden paper", () => {
    expect(stripState(project({ hidden: true }), entry({ ci: "ERROR" }), false).paper).toBe("hidden");
  });
});

describe("compareStrips", () => {
  const strip = (over: Partial<ProjectInfo>, ci: "FAILURE" | null, behind = 0) => {
    const p = project({ aheadBehind: { ahead: 0, behind }, ...over });
    return { project: p, state: stripState(p, entry({ ci }), false) };
  };

  it("orders no-go, then hold, then the rest, newest commit first", () => {
    const quietOld = strip({ name: "quiet-old", lastCommitDate: "2026-01-01" }, null);
    const quietNew = strip({ name: "quiet-new", lastCommitDate: "2026-11-01" }, null);
    const hold = strip({ name: "hold" }, null, 1);
    const nogo = strip({ name: "nogo" }, "FAILURE");
    const sorted = [quietOld, hold, quietNew, nogo].sort(compareStrips).map((s) => s.project.name);
    expect(sorted).toEqual(["nogo", "hold", "quiet-new", "quiet-old"]);
  });
});

describe("staleParks", () => {
  const ci = entry({ ci: "FAILURE", ciUrl: "https://ci" });
  const at = (p: ProjectInfo, e = ci) => ({ project: p, state: stripState(p, e, false) });

  it("keeps a park while the issues are the ones that were parked", () => {
    const parked = project({ parkedFingerprint: "ci:CI failing" });
    expect(staleParks([at(parked)])).toEqual([]);
  });

  it("ends a park once the issues change", () => {
    const behindToo = project({ parkedFingerprint: "ci:CI failing", aheadBehind: { ahead: 0, behind: 3 } });
    expect(staleParks([at(behindToo)])).toEqual(["alpha"]);
  });

  it("ends a park once the issues clear, so their return isn't hidden", () => {
    const fixed = project({ parkedFingerprint: "ci:CI failing" });
    expect(staleParks([at(fixed, entry({ ci: "SUCCESS" }))])).toEqual(["alpha"]);
  });

  it("ignores projects that were never parked", () => {
    expect(staleParks([at(project())])).toEqual([]);
  });
});

describe("nextSteps", () => {
  const item = (p: ProjectInfo, e?: OverviewEntry, problems: ContainerProblem[] = []) => ({ project: p, state: stripState(p, e, false, problems) });

  it("lists one step per issue, failures first, then the most recently worked-on project", () => {
    const old = item(project({ name: "old", lastCommitDate: "2026-01-01T00:00:00Z", aheadBehind: { ahead: 2, behind: 0 } }));
    const fresh = item(project({ name: "fresh", lastCommitDate: "2026-11-01T00:00:00Z", aheadBehind: { ahead: 0, behind: 3 } }));
    const failing = item(project({ name: "failing", lastCommitDate: "2025-01-01T00:00:00Z" }), entry({ ci: "FAILURE", ciUrl: "https://ci" }));
    expect(nextSteps([old, fresh, failing]).map((s) => [s.project, s.reason, s.severity])).toEqual([
      ["failing", "ci", "nogo"],
      ["fresh", "behind", "hold"],
      ["old", "ahead", "hold"],
    ]);
  });

  it("gives each issue its action, or a hand-off when the reason has none", () => {
    const p = project({
      aheadBehind: { ahead: 1, behind: 2 },
      files: [{ path: "a.ts", index: "U", workingDir: "U" }],
    });
    const steps = nextSteps([item(p, entry({ ci: "FAILURE", ciUrl: "https://ci" }), [container("db", "oom")])]);
    expect(Object.fromEntries(steps.map((s) => [s.reason, s.action]))).toEqual({
      "container:app/db": { kind: "logs" },
      ci: { kind: "link", href: "https://ci", label: "Checks" },
      conflict: { kind: "editor" },
      diverged: { kind: "rebase" },
    });
  });

  it("turns ahead and behind into one sync action each way", () => {
    const of = (ahead: number, behind: number) => nextSteps([item(project({ aheadBehind: { ahead, behind } }))]).map((s) => [s.reason, s.label, s.action]);
    expect(of(0, 3)).toEqual([["behind", "3 commits to pull", { kind: "pull" }]]);
    expect(of(2, 0)).toEqual([["ahead", "2 commits to push", { kind: "push" }]]);
    expect(of(2, 3)).toEqual([["diverged", "2 commits to push, 3 to pull · needs a rebase", { kind: "rebase" }]]);
  });

  it("leaves out notes, which never need action", () => {
    expect(nextSteps([item(project({ uncommittedChanges: 4 }))])).toEqual([]);
  });

  it("adds ports reachable from the network as a step to fix", () => {
    const steps = nextSteps([], { analytics: [9001, 9000], quiet: [] });
    expect(steps).toEqual([
      { key: "analytics/exposed", project: "analytics", severity: "hold", reason: "exposed", label: "2 ports reachable from your network (9000, 9001)", action: { kind: "ports" } },
    ]);
  });
});

describe("leftRunning", () => {
  const now = Date.parse("2026-11-11T12:00:00Z");
  it("flags a run older than a day with no commit since it started", () => {
    expect(leftRunning("2026-11-08T09:00:00Z", "2026-11-07T18:00:00Z", now)).toBe(true);
    expect(leftRunning("2026-11-08T09:00:00Z", undefined, now)).toBe(true);
  });

  it("leaves alone a run with commits since, or one under a day old", () => {
    expect(leftRunning("2026-11-08T09:00:00Z", "2026-11-10T16:00:00Z", now)).toBe(false);
    expect(leftRunning("2026-11-11T01:00:00Z", undefined, now)).toBe(false);
    expect(leftRunning(null, undefined, now)).toBe(false);
  });
});
