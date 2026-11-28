import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CiData } from "./ci";
import type { GitHubRepo } from "./overview";

// `gh` is never run: execFile is mocked and each test decides what it prints.
// The project folders are mocked too. Payloads follow what `gh api graphql`
// returned for the real query (see ciQuery).
const { runGh } = vi.hoisted(() => ({ runGh: vi.fn() }));
vi.mock("child_process", async (importOriginal) => {
  const actual = await importOriginal<typeof import("child_process")>();
  const util = await import("util");
  const execFile = Object.assign(
    () => {
      throw new Error("ci.ts only uses the promise form of execFile");
    },
    { [util.promisify.custom]: (...args: unknown[]) => runGh(...args) }
  );
  return { ...actual, execFile, default: { ...actual, execFile } };
});

const repos: GitHubRepo[] = [
  { project: "web", owner: "acme", name: "web", branch: "main" },
  { project: "api", owner: "acme", name: "api", branch: "feat/login" },
];
vi.mock("./overview", () => ({
  projectFolders: () => repos.map((r) => ({ name: r.project, dir: `/projects/${r.project}` })),
  githubRepoFor: async (project: string) => repos.find((r) => r.project === project) ?? null,
}));

async function load() {
  vi.resetModules();
  return import("./ci");
}

const checkRun = (name: string, status: string, conclusion: string | null, runId: number | null = 101) => ({
  __typename: "CheckRun",
  name,
  status,
  conclusion,
  detailsUrl: `https://github.com/acme/web/actions/runs/${runId}/job/1`,
  checkSuite: { workflowRun: runId ? { databaseId: runId, createdAt: "2026-11-27T10:00:00Z", url: `https://github.com/acme/web/actions/runs/${runId}`, workflow: { name: "CI" } } : null },
});
const status = (context: string, state: string) => ({ __typename: "StatusContext", context, state, targetUrl: `https://ci.example/${context}` });

function commit(oid: string, state: string | null, nodes: unknown[] = []) {
  return {
    oid,
    url: `https://github.com/acme/x/commit/${oid}`,
    messageHeadline: `Commit ${oid}`,
    committedDate: "2026-11-27T09:00:00Z",
    statusCheckRollup: state ? { state, contexts: { totalCount: nodes.length + 2, nodes } } : null,
  };
}
const ref = (name: string, target: unknown) => ({ name, target });
const repoNode = (nameWithOwner: string, def: unknown, cur: unknown) => ({ nameWithOwner, defaultBranchRef: def, ref: cur });
const pr = (repo: string, number: number, headCommit: unknown, headRefName = "feat/x") => ({
  number,
  title: `PR ${number}`,
  url: `https://github.com/${repo}/pull/${number}`,
  headRefName,
  repository: { nameWithOwner: repo },
  commits: { nodes: [{ commit: headCommit }] },
});

describe("toCiStatus", () => {
  it("lists a checked-out default branch once, as both", async () => {
    const { toCiStatus } = await load();
    const main = commit("a1", "SUCCESS");
    const s = toCiStatus({ viewer: { login: "me" }, r0: repoNode("acme/web", ref("main", main), ref("main", main)) }, [repos[0]]);
    expect(s.targets).toHaveLength(1);
    expect(s.targets[0]).toMatchObject({ key: "acme/web branch:main", kind: "branch", project: "web", isDefault: true, checkedOut: true, state: "SUCCESS", total: 2 });
  });

  it("lists a feature branch and the default branch separately", async () => {
    const { toCiStatus } = await load();
    const s = toCiStatus(
      { viewer: { login: "me" }, r0: repoNode("acme/api", ref("main", commit("m1", "SUCCESS")), ref("feat/login", commit("f1", "FAILURE"))) },
      [repos[1]]
    );
    expect(s.targets.map((t) => [t.branch, t.checkedOut, t.isDefault, t.state])).toEqual([
      ["feat/login", true, false, "FAILURE"],
      ["main", false, true, "SUCCESS"],
    ]);
  });

  it("keeps only failing and running checks, failing first, with their Actions runs", async () => {
    const { toCiStatus } = await load();
    const c = commit("a1", "FAILURE", [
      checkRun("lint", "COMPLETED", "SUCCESS"),
      checkRun("docs", "COMPLETED", "SKIPPED"),
      checkRun("test", "COMPLETED", "FAILURE", 7),
      checkRun("build", "IN_PROGRESS", null, 8),
      checkRun("deploy", "COMPLETED", "TIMED_OUT", null),
      status("vercel", "ERROR"),
      status("netlify", "PENDING"),
      status("codecov", "SUCCESS"),
      null,
    ]);
    const s = toCiStatus({ viewer: { login: "me" }, r0: repoNode("acme/web", ref("main", c), ref("main", c)) }, [repos[0]]);
    const checks = s.targets[0].checks;
    expect(checks.map((x) => [x.name, x.state, x.run?.id ?? null])).toEqual([
      ["deploy", "failing", null],
      ["test", "failing", 7],
      ["vercel", "failing", null],
      ["build", "pending", 8],
      ["netlify", "pending", null],
    ]);
    expect(checks[1].run).toEqual({ id: 7, workflow: "CI", url: "https://github.com/acme/web/actions/runs/7", createdAt: "2026-11-27T10:00:00Z" });
  });

  it("folds a PR into the branch row with the same head commit", async () => {
    const { toCiStatus } = await load();
    const head = commit("f1", "FAILURE");
    const s = toCiStatus(
      {
        viewer: { login: "me" },
        r0: repoNode("acme/api", ref("main", commit("m1", "SUCCESS")), ref("feat/login", head)),
        prs: { nodes: [pr("acme/api", 12, head, "feat/login")] } as CiData["prs"],
      },
      [repos[1]]
    );
    expect(s.targets.map((t) => t.key)).toEqual(["acme/api branch:feat/login", "acme/api branch:main"]);
    expect(s.targets[0].pr).toEqual({ number: 12, title: "PR 12", url: "https://github.com/acme/api/pull/12" });
  });

  it("lists other PRs on their own, with the project when the repo is cloned here", async () => {
    const { toCiStatus } = await load();
    const s = toCiStatus(
      {
        viewer: { login: "me" },
        r0: repoNode("acme/web", ref("main", commit("a1", "SUCCESS")), ref("main", commit("a1", "SUCCESS"))),
        // A null node and an empty one ({}): results the login can't read.
        prs: { nodes: [pr("Acme/Web", 3, commit("p3", "PENDING")), pr("other/lib", 9, commit("p9", "FAILURE")), null, {}] } as CiData["prs"],
      },
      [repos[0]]
    );
    const prs = s.targets.filter((t) => t.kind === "pr");
    expect(prs.map((t) => [t.key, t.project, t.state, t.branch])).toEqual([
      ["Acme/Web pr:3", "web", "PENDING", "feat/x"],
      ["other/lib pr:9", null, "FAILURE", "feat/x"],
    ]);
  });

  it("skips repos the login can't see and branches that aren't pushed", async () => {
    const { toCiStatus } = await load();
    const s = toCiStatus({ viewer: { login: "me" }, r0: null, r1: repoNode("acme/api", ref("main", commit("m1", "SUCCESS")), null) }, repos);
    expect(s.targets.map((t) => t.key)).toEqual(["acme/api branch:main"]);
    expect(s.targets[0]).toMatchObject({ checkedOut: false, project: "api" });
  });

  it("lists a branch two clones have checked out once", async () => {
    const { toCiStatus } = await load();
    const main = commit("a1", "SUCCESS");
    const node = repoNode("acme/web", ref("main", main), ref("main", main));
    const s = toCiStatus({ viewer: { login: "me" }, r0: node, r1: node }, [repos[0], { ...repos[0], project: "web-2" }]);
    expect(s.targets.map((t) => [t.key, t.project])).toEqual([["acme/web branch:main", "web"]]);
  });
});

describe("parseLog", () => {
  const esc = String.fromCharCode(27);

  it("groups lines by job and step, without timestamps, colours or group markers", async () => {
    const { parseLog } = await load();
    const log = [
      "test\tRun tests\t2026-11-27T10:00:01.1234567Z ##[group]Run npm test",
      "test\tRun tests\t2026-11-27T10:00:02.0000000Z ##[endgroup]",
      `test\tRun tests\t2026-11-27T10:00:03.0000000Z ${esc}[31mFAIL${esc}[0m src/a.test.ts`,
      "test\tRun tests\t2026-11-27T10:00:04.0000000Z ##[error]Process completed with exit code 1.\r",
      "lint\tRun eslint\t2026-11-27T10:00:05.0000000Z error  no-unused-vars",
      "",
    ].join("\n");
    expect(parseLog(log)).toEqual({
      groups: [
        { job: "test", step: "Run tests", lines: ["Run npm test", "FAIL src/a.test.ts", "Error: Process completed with exit code 1."], omitted: 0 },
        { job: "lint", step: "Run eslint", lines: ["error  no-unused-vars"], omitted: 0 },
      ],
    });
  });

  it("keeps the last LOG_LINES lines of a long step", async () => {
    const { parseLog, LOG_LINES } = await load();
    const log = Array.from({ length: LOG_LINES + 5 }, (_, i) => `job\tstep\t2026-11-27T10:00:00Z line ${i}`).join("\n");
    const [g] = parseLog(log).groups;
    expect(g.omitted).toBe(5);
    expect(g.lines).toHaveLength(LOG_LINES);
    expect(g.lines.at(-1)).toBe(`line ${LOG_LINES + 4}`);
  });

  it("keeps lines it can't split, as they are", async () => {
    const { parseLog } = await load();
    expect(parseLog("something went wrong").groups).toEqual([{ job: "", step: "", lines: ["something went wrong"], omitted: 0 }]);
  });
});

describe("parseRun", () => {
  it("accepts owner/name and a positive run id", async () => {
    const { parseRun } = await load();
    expect(parseRun("acme/web", "24649575628")).toEqual({ repo: "acme/web", id: 24649575628 });
    expect(parseRun("my-org/repo.name_2", 7)).toEqual({ repo: "my-org/repo.name_2", id: 7 });
  });

  it.each([
    ["acme", "1"],
    ["acme/web/extra", "1"],
    ["../etc/passwd", "1"],
    ["acme/web; rm -rf /", "1"],
    ["-R/web", "1"],
    ["acme/web", "0"],
    ["acme/web", "-1"],
    ["acme/web", "1e3"],
    ["acme/web", "12345678901234567890"],
    ["acme/web", ""],
    [null, "1"],
    ["acme/web", null],
  ])("rejects %j, %j", async (repo, id) => {
    const { parseRun } = await load();
    expect(parseRun(repo, id)).toBeNull();
  });
});

describe("a failing run's log and re-run", () => {
  const failing = commit("a1", "FAILURE", [checkRun("test", "COMPLETED", "FAILURE", 555)]);
  const answer = JSON.stringify({ data: { viewer: { login: "me" }, r0: repoNode("Acme/Web", ref("main", failing), ref("main", failing)), r1: null, prs: { nodes: [] } } });

  beforeEach(() => {
    runGh.mockReset();
    runGh.mockImplementation(async (_cmd: string, args: string[]) => {
      if (args[0] === "api") return { stdout: answer, stderr: "" };
      if (args[0] === "run" && args[1] === "view") return { stdout: "test\tRun tests\t2026-11-27T10:00:00Z boom\n", stderr: "" };
      if (args[0] === "run" && args[1] === "rerun") return { stdout: "", stderr: "" };
      throw new Error(`unexpected gh ${args.join(" ")}`);
    });
  });

  it("reads the log of a failing run from the latest CI, naming the repo as GitHub does", async () => {
    const { failedLog } = await load();
    const log = await failedLog("acme/web", 555);
    expect(log.groups[0].lines).toEqual(["boom"]);
    expect(runGh).toHaveBeenLastCalledWith("gh", ["run", "view", "555", "--log-failed", "-R", "Acme/Web"], expect.any(Object));
  });

  it("refuses a run that isn't failing in the latest CI, without asking gh about it", async () => {
    const { failedLog, rerunFailed } = await load();
    await expect(failedLog("acme/web", 999)).rejects.toMatchObject({ status: 404, reason: "unknown-run" });
    await expect(rerunFailed("other/repo", 555)).rejects.toMatchObject({ status: 404, reason: "unknown-run" });
    expect(runGh.mock.calls.every(([, args]) => (args as string[])[0] === "api")).toBe(true);
  });

  it("says when GitHub no longer has the logs", async () => {
    const { failedLog } = await load();
    runGh.mockImplementation(async (_cmd: string, args: string[]) => {
      if (args[0] === "api") return { stdout: answer, stderr: "" };
      throw Object.assign(new Error("exit 1"), { stderr: "failed to get run log: HTTP 410: Server Error (https://api.github.com/repos/Acme/Web/actions/runs/555/logs)" });
    });
    await expect(failedLog("acme/web", 555)).rejects.toMatchObject({ status: 410, reason: "expired" });
  });

  it("re-runs the failed jobs, then asks GitHub afresh", async () => {
    const { ciStatus, rerunFailed } = await load();
    await ciStatus();
    await rerunFailed("acme/web", 555);
    expect(runGh).toHaveBeenLastCalledWith("gh", ["run", "rerun", "555", "--failed", "-R", "Acme/Web"], expect.any(Object));
    const before = runGh.mock.calls.length;
    await ciStatus();
    expect(runGh.mock.calls.length).toBe(before + 1);
  });

  it("explains a gh failure on re-run", async () => {
    const { rerunFailed } = await load();
    runGh.mockImplementation(async (_cmd: string, args: string[]) => {
      if (args[0] === "api") return { stdout: answer, stderr: "" };
      throw Object.assign(new Error("exit 1"), { stderr: "run 555 cannot be rerun; This workflow run cannot be retried" });
    });
    await expect(rerunFailed("acme/web", 555)).rejects.toMatchObject({ status: 502, reason: "failed", message: "run 555 cannot be rerun; This workflow run cannot be retried" });
  });
});

/** gh fails: the call throws (from inside, as execFile's promise rejects). */
const ghThrows = (fields: Record<string, unknown>) =>
  runGh.mockImplementation(async () => {
    throw Object.assign(new Error("Command failed: gh api graphql"), fields);
  });

describe("ciStatus", () => {
  // A block, not `() => runGh.mockReset()`: a function returned from beforeEach runs as teardown.
  beforeEach(() => {
    runGh.mockReset();
  });

  it("passes repo and branch names as fields, never inside the query", async () => {
    const { ciStatus } = await load();
    runGh.mockResolvedValue({ stdout: JSON.stringify({ data: { viewer: { login: "me" }, r0: null, r1: null, prs: { nodes: [] } } }), stderr: "" });
    await ciStatus({ fresh: true });
    const args = runGh.mock.calls[0][1] as string[];
    const query = args[args.indexOf("-f") + 1];
    expect(query).not.toMatch(/acme|feat\/login/);
    expect(args).toEqual(expect.arrayContaining(["o0=acme", "n0=web", "b0=refs/heads/main", "o1=acme", "n1=api", "b1=refs/heads/feat/login"]));
  });

  it("shows what it could read when part of the answer errors", async () => {
    const { ciStatus } = await load();
    const partial = JSON.stringify({ data: { viewer: { login: "me" }, r0: null, r1: null, prs: { nodes: [] } }, errors: [{ message: "Could not resolve to a Repository with the name 'acme/web'." }] });
    ghThrows({ stdout: partial, stderr: "gh: Could not resolve to a Repository" });
    const s = await ciStatus({ fresh: true });
    expect(s.warning).toBe("Some CI couldn't be read: Could not resolve to a Repository with the name 'acme/web'.");
  });

  it.each([
    [{ code: "ENOENT" }, 503, "missing"],
    [{ stderr: "To get started with GitHub CLI, please run:  gh auth login" }, 401, "signed-out"],
    [{ stderr: "API rate limit exceeded" }, 429, "rate-limited"],
  ])("explains %j", async (failure, statusCode, reason) => {
    const { ciStatus } = await load();
    ghThrows(failure);
    await expect(ciStatus({ fresh: true })).rejects.toMatchObject({ status: statusCode, reason });
  });
});
