import { execFileSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { allGitLeftovers, gitLeftovers, mapLimit, parseHeads, parseStashes, parseWorktreeBranches, removeGitLeftovers } from "./cleanupGit";

// Real git, in throwaway repos under the system temp folder: a bare "origin",
// and a clone with a branch of each kind. Nothing outside the temp folder is
// read or written.

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "workbench-cleanup-git-")));
const env = {
  ...process.env,
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.com",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.com",
  GIT_CONFIG_GLOBAL: path.join(root, "no-global-config"),
  GIT_CONFIG_NOSYSTEM: "1",
};
const run = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, env, stdio: "pipe" }).toString().trim();
const commit = (cwd: string, file: string, text = file) => {
  fs.writeFileSync(path.join(cwd, file), text);
  run(cwd, "add", file);
  run(cwd, "commit", "-q", "-m", `add ${file}`);
};

let n = 0;
/** A clone of a fresh origin, on main, with one commit pushed. */
function repo() {
  const dir = path.join(root, `case-${++n}`);
  const origin = `${dir}-origin.git`;
  fs.mkdirSync(dir);
  run(root, "init", "-q", "--bare", "-b", "main", origin);
  run(dir, "init", "-q", "-b", "main");
  run(dir, "remote", "add", "origin", origin);
  commit(dir, "README.md");
  run(dir, "push", "-q", "-u", "origin", "main");
  run(dir, "remote", "set-head", "origin", "main");
  return { dir, origin };
}

/**
 * main plus: merged (merged into main), unmerged (work of its own), gone (pushed, then its
 * remote branch deleted), develop (merged, but a long-lived name), worktree-branch (merged,
 * checked out in another worktree), and a stash.
 */
function busyRepo() {
  const r = repo();
  const { dir } = r;
  run(dir, "switch", "-q", "-c", "merged");
  commit(dir, "merged.txt");
  run(dir, "switch", "-q", "main");
  run(dir, "merge", "-q", "--no-ff", "-m", "merge", "merged");
  run(dir, "branch", "unmerged");
  run(dir, "switch", "-q", "unmerged");
  commit(dir, "unmerged.txt");
  run(dir, "switch", "-q", "-c", "gone");
  commit(dir, "gone.txt");
  run(dir, "push", "-q", "-u", "origin", "gone");
  run(dir, "push", "-q", "origin", "--delete", "gone");
  run(dir, "fetch", "-q", "--prune");
  run(dir, "switch", "-q", "main");
  run(dir, "branch", "develop");
  run(dir, "branch", "worktree-branch");
  run(dir, "worktree", "add", "-q", path.join(root, `wt-${n}`), "worktree-branch");
  fs.writeFileSync(path.join(dir, "README.md"), "changed");
  run(dir, "stash", "push", "-q", "-m", "half-done idea");
  return r;
}

afterAll(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

beforeEach(() => {
  // gitinfo's git() inherits process.env: no user or system config there either.
  vi.stubEnv("GIT_CONFIG_GLOBAL", env.GIT_CONFIG_GLOBAL);
  vi.stubEnv("GIT_CONFIG_NOSYSTEM", "1");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("parsers", () => {
  it("reads for-each-ref lines", () => {
    expect(parseHeads("main\x1f\x1f2026-01-01T00:00:00Z\x1f*\nold\x1fgone\x1f2025-01-01T00:00:00Z\x1f \n")).toEqual([
      { name: "main", gone: false, date: "2026-01-01T00:00:00Z", current: true },
      { name: "old", gone: true, date: "2025-01-01T00:00:00Z", current: false },
    ]);
  });

  it("reads stash lines", () => {
    expect(parseStashes("abc\x1fWIP on main: idea\x1f2026-01-01T00:00:00Z\n")).toEqual([{ sha: "abc", message: "WIP on main: idea", date: "2026-01-01T00:00:00Z" }]);
  });

  it("reads the branches checked out in worktrees", () => {
    expect(parseWorktreeBranches("worktree /a\nHEAD 1\nbranch refs/heads/main\n\nworktree /b\nHEAD 2\nbranch refs/heads/feature/x\n\nworktree /c\ndetached\n")).toEqual(new Set(["main", "feature/x"]));
  });

  it("maps with a limit, in order", async () => {
    let running = 0;
    let most = 0;
    const out = await mapLimit([5, 1, 3, 2, 4], 2, async (x) => {
      most = Math.max(most, ++running);
      await new Promise((r) => setTimeout(r, x));
      running--;
      return x * 10;
    });
    expect(out).toEqual([50, 10, 30, 20, 40]);
    expect(most).toBe(2);
    expect(await mapLimit([], 3, async (x) => x)).toEqual([]);
  });
});

describe("gitLeftovers", () => {
  it("finds merged and gone branches and stashes, and nothing it should keep", async () => {
    const { dir } = busyRepo();
    const found = await gitLeftovers("app", dir);
    expect(found.base).toBe("main");
    expect(found.branches.map((b) => [b.name, b.kind])).toEqual(expect.arrayContaining([["merged", "merged"], ["gone", "gone"]]));
    expect(found.branches.map((b) => b.name).sort()).toEqual(["gone", "merged"]);
    expect(found.stashes).toHaveLength(1);
    expect(found.stashes[0].message).toMatch(/half-done idea/);
    expect(found.stashes[0].sha).toMatch(/^[0-9a-f]{40}$/);
  });

  it("never offers the checked-out branch", async () => {
    const { dir } = busyRepo();
    run(dir, "switch", "-q", "merged");
    const found = await gitLeftovers("app", dir);
    expect(found.branches.map((b) => b.name)).not.toContain("merged");
  });

  it("counts a branch merged on the remote as merged, even before main is pulled", async () => {
    const { dir } = repo();
    run(dir, "switch", "-q", "-c", "feature");
    commit(dir, "feature.txt");
    // Merged on "GitHub": pushed straight into origin's main, which this main hasn't pulled.
    run(dir, "push", "-q", "origin", "feature:main");
    run(dir, "switch", "-q", "main");
    run(dir, "fetch", "-q");
    const found = await gitLeftovers("app", dir);
    expect(found.branches).toEqual([expect.objectContaining({ name: "feature", kind: "merged" })]);
  });

  it("falls back to a usual default branch without origin/HEAD, and offers no merged branches without one", async () => {
    const plain = path.join(root, "plain");
    fs.mkdirSync(plain);
    run(plain, "init", "-q", "-b", "master");
    commit(plain, "a.txt");
    run(plain, "branch", "done");
    expect((await gitLeftovers("plain", plain)).branches).toEqual([expect.objectContaining({ name: "done", kind: "merged" })]);
    expect((await gitLeftovers("plain", plain)).base).toBe("master");

    const odd = path.join(root, "odd");
    fs.mkdirSync(odd);
    run(odd, "init", "-q", "-b", "trunk-ish");
    commit(odd, "a.txt");
    run(odd, "branch", "other");
    const found = await gitLeftovers("odd", odd);
    expect(found.base).toBeNull();
    expect(found.branches).toEqual([]);
  });

  it("lists only repos with something to clean", async () => {
    const busy = busyRepo();
    const clean = repo();
    const notRepo = path.join(root, "not-a-repo");
    fs.mkdirSync(notRepo);
    const found = await allGitLeftovers([
      { name: "busy", dir: busy.dir },
      { name: "clean", dir: clean.dir },
      { name: "folder", dir: notRepo },
    ]);
    expect(found.map((p) => p.project)).toEqual(["busy"]);
  });
});

describe("removeGitLeftovers", () => {
  it("deletes the asked branches and drops the asked stash", async () => {
    const { dir } = busyRepo();
    const before = await gitLeftovers("app", dir);
    const r = await removeGitLeftovers("app", dir, ["merged", "gone"], [before.stashes[0].sha]);
    expect(r).toEqual({ removed: 3, failed: [] });
    const heads = run(dir, "for-each-ref", "--format=%(refname:short)", "refs/heads").split("\n");
    expect(heads).not.toContain("merged");
    expect(heads).not.toContain("gone");
    expect(heads).toEqual(expect.arrayContaining(["main", "unmerged", "develop", "worktree-branch"]));
    expect(run(dir, "stash", "list")).toBe("");
  });

  it("drops stashes by commit, keeping the others", async () => {
    const { dir } = busyRepo();
    fs.writeFileSync(path.join(dir, "README.md"), "second");
    run(dir, "stash", "push", "-q", "-m", "second idea");
    fs.writeFileSync(path.join(dir, "README.md"), "third");
    run(dir, "stash", "push", "-q", "-m", "third idea");
    const stashes = (await gitLeftovers("app", dir)).stashes;
    expect(stashes.map((s) => s.message)).toEqual([expect.stringMatching(/third/), expect.stringMatching(/second/), expect.stringMatching(/half-done/)]);
    // The newest and the oldest go; the middle one stays.
    const r = await removeGitLeftovers("app", dir, [], [stashes[2].sha, stashes[0].sha]);
    expect(r.removed).toBe(2);
    expect(run(dir, "stash", "list")).toMatch(/second idea/);
    expect(run(dir, "stash", "list").split("\n")).toHaveLength(1);
  });

  it("keeps what doesn't qualify, whatever the request says", async () => {
    const { dir } = busyRepo();
    const r = await removeGitLeftovers("app", dir, ["unmerged", "main", "develop", "worktree-branch", "no-such-branch"], ["0".repeat(40)]);
    expect(r.removed).toBe(0);
    expect(r.failed.map((f) => f.item)).toEqual(["app: unmerged", "app: main", "app: develop", "app: worktree-branch", "app: no-such-branch", `app: stash ${"0".repeat(7)}`]);
    expect(run(dir, "for-each-ref", "--format=%(refname:short)", "refs/heads").split("\n")).toEqual(expect.arrayContaining(["main", "unmerged", "develop", "worktree-branch"]));
    expect(run(dir, "stash", "list")).toMatch(/half-done idea/);
  });
});
