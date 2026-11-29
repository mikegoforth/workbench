import fs from "fs";
import os from "os";
import path from "path";
import { beforeEach, describe, expect, it, vi } from "vitest";

// git never runs: execFile is mocked, and each test decides what it prints.
// The project folders are real (a temporary folder), so the .git check is real.
const { runGit } = vi.hoisted(() => ({ runGit: vi.fn() }));
vi.mock("child_process", async (importOriginal) => {
  const actual = await importOriginal<typeof import("child_process")>();
  const util = await import("util");
  const execFile = Object.assign(
    () => {
      throw new Error("workLog.ts only uses the promise form of execFile");
    },
    { [util.promisify.custom]: (...args: unknown[]) => runGit(...args) }
  );
  return { ...actual, execFile, default: { ...actual, execFile } };
});

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "workbench-worklog-")));
for (const name of ["web", "api"]) fs.mkdirSync(path.join(root, name, ".git"), { recursive: true });
fs.mkdirSync(path.join(root, "notes"));
vi.mock("./overview", () => ({
  projectFolders: () => ["web", "api", "notes"].map((name) => ({ name, dir: path.join(root, name) })),
}));

async function load() {
  vi.resetModules();
  return import("./workLog");
}

const line = (hash: string, at: string, subject: string) => [hash, at, subject].join("\x1f");

/** git answers per repo: its user.email, and its log. */
function repos(by: Record<string, { email?: string; log: string[] }>) {
  runGit.mockImplementation(async (_cmd: string, args: string[]) => {
    const name = path.basename(args[1]);
    const repo = by[name];
    if (!repo) throw new Error(`no repo ${name}`);
    if (args[2] === "config") {
      if (!repo.email) throw Object.assign(new Error("exit 1"), { code: 1 });
      return { stdout: `${repo.email}\n`, stderr: "" };
    }
    return { stdout: repo.log.join("\n") + "\n", stderr: "" };
  });
}

beforeEach(() => {
  runGit.mockReset();
});

describe("workLog", () => {
  it("collects your commits from every repo, newest first", async () => {
    const { workLog } = await load();
    repos({
      web: { email: "me@example.com", log: [line("a1", "2026-11-28T09:00:00-08:00", "Fix the header"), line("a0", "2026-11-26T18:30:00-08:00", "Start")] },
      api: { email: "me@example.com", log: [line("b1", "2026-11-28T11:15:00-08:00", "Add rate limits")] },
    });
    const log = await workLog({ days: 30, fresh: true });
    expect(log.entries.map((e) => [e.project, e.hash, e.subject])).toEqual([
      ["api", "b1", "Add rate limits"],
      ["web", "a1", "Fix the header"],
      ["web", "a0", "Start"],
    ]);
  });

  it("asks git for your commits on local branches, matching the email literally", async () => {
    const { workLog } = await load();
    repos({ web: { email: "me+work@example.com", log: [] }, api: { log: [] } });
    await workLog({ days: 7, fresh: true });
    const logCall = runGit.mock.calls.map(([, args]) => args as string[]).find((a) => a[1].endsWith("web") && a[2] === "log")!;
    expect(logCall).toEqual(expect.arrayContaining(["--branches", "--no-merges", "--fixed-strings", "--author=me+work@example.com"]));
    expect(logCall.find((a) => a.startsWith("--since="))).toMatch(/^--since=\d{4}-\d\d-\d\dT/);
    // No email set up in a repo: its commits aren't filtered by author.
    const apiCall = runGit.mock.calls.map(([, args]) => args as string[]).find((a) => a[1].endsWith("api") && a[2] === "log")!;
    expect(apiCall.some((a) => a.startsWith("--author="))).toBe(false);
  });

  it("skips folders that aren't repos, and repos git can't read", async () => {
    const { workLog } = await load();
    runGit.mockImplementation(async (_cmd: string, args: string[]) => {
      if (path.basename(args[1]) === "api") throw new Error("fatal: not a git repository");
      return { stdout: args[2] === "config" ? "me@example.com\n" : line("a1", "2026-11-28T09:00:00Z", "Work") + "\n", stderr: "" };
    });
    const log = await workLog({ days: 7, fresh: true });
    expect(log.entries.map((e) => e.project)).toEqual(["web"]);
    expect(runGit.mock.calls.some(([, args]) => path.basename((args as string[])[1]) === "notes")).toBe(false);
  });

  it("keeps a subject that contains the separator, and drops malformed lines", async () => {
    const { workLog } = await load();
    repos({ web: { email: "me@example.com", log: [line("a1", "2026-11-28T09:00:00Z", "One\x1ftwo"), "garbage", line("a2", "not a date", "x")] }, api: { log: [] } });
    const log = await workLog({ days: 7, fresh: true });
    expect(log.entries.map((e) => e.subject)).toEqual(["One\x1ftwo"]);
  });
});

describe("parseDays", () => {
  it("takes a whole number of days, up to a year", async () => {
    const { parseDays, DEFAULT_DAYS, MAX_DAYS } = await load();
    expect(parseDays("30")).toBe(30);
    expect(parseDays("5000")).toBe(MAX_DAYS);
    for (const bad of [null, "", "0", "-5", "1.5", "30; rm -rf /", "1e3"]) expect(parseDays(bad)).toBe(DEFAULT_DAYS);
  });
});
