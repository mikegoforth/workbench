import { execFile } from "child_process";
import fs from "fs";
import path from "path";
import { promisify } from "util";
import { BranchSummary, CommitLine, GitHistory, UpstreamCompare } from "./types";

const run = promisify(execFile);
const COMMITS = 10;

export class GitError extends Error {}

/**
 * Run git in `dir`. GIT_TERMINAL_PROMPT=0 makes git fail instead of waiting
 * forever for credentials it can't ask for (there's no terminal here). Throws
 * a GitError with git's own reason. Cleanup (cleanupGit.ts) uses it too.
 */
export async function git(dir: string, args: string[], timeout: number) {
  try {
    return await run("git", args, {
      cwd: dir,
      timeout,
      maxBuffer: 10 * 1024 * 1024,
      windowsHide: true,
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
    });
  } catch (e) {
    const err = e as NodeJS.ErrnoException & { stderr?: string; killed?: boolean };
    if (err.killed) throw new GitError(`git ${args[0]} timed out`);
    // git's "hint:" lines are advice, not the error; they'd crowd out the reason.
    const lines = err.stderr?.trim().split("\n").filter((l) => l.trim() && !/^hint:/.test(l.trim())) ?? [];
    throw new GitError(lines.slice(-2).join(" ") || err.message);
  }
}

/** Last meaningful line of git's output, for a one-line status message. */
function summary(stdout: string, stderr: string): string {
  const lines = `${stdout}\n${stderr}`.split("\n").map((l) => l.trim()).filter(Boolean);
  return lines[lines.length - 1] ?? "";
}

export async function fetchRemotes(dir: string): Promise<string> {
  const { stdout, stderr } = await git(dir, ["fetch", "--all", "--prune"], 60_000);
  return summary(stdout, stderr) || "Up to date";
}

/** Pull only if it fast-forwards: never creates a merge commit or conflicts. */
export async function pullFastForward(dir: string): Promise<string> {
  const { stdout, stderr } = await git(dir, ["pull", "--ff-only"], 120_000);
  return summary(stdout, stderr) || "Up to date";
}

// ---- Syncing a branch that's ahead, behind or both ---------------------------

const COMPARE_LIMIT = 20;
const SHA = /^[0-9a-f]{40}$/;

const head = async (dir: string) => (await git(dir, ["rev-parse", "HEAD"], 10_000)).stdout.trim();

async function currentBranch(dir: string): Promise<string | null> {
  const name = (await git(dir, ["rev-parse", "--abbrev-ref", "HEAD"], 10_000)).stdout.trim();
  return name && name !== "HEAD" ? name : null;
}

async function upstreamOf(dir: string): Promise<string | null> {
  try {
    return (await git(dir, ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"], 10_000)).stdout.trim() || null;
  } catch {
    return null;
  }
}

/** Changed tracked files (untracked ones don't get in a rebase's way). */
async function trackedChanges(dir: string): Promise<number> {
  return (await git(dir, ["status", "--porcelain", "--untracked-files=no"], 10_000)).stdout.split("\n").filter(Boolean).length;
}

async function commitsIn(dir: string, range: string[]): Promise<{ list: CommitLine[]; count: number }> {
  const [log, count] = await Promise.all([
    git(dir, ["log", `-${COMPARE_LIMIT}`, `--format=%h${FIELD}%s${FIELD}%an${RECORD}`, ...range], 10_000),
    git(dir, ["rev-list", "--count", ...range], 10_000),
  ]);
  const list = log.stdout
    .split(RECORD)
    .map((r) => r.trim())
    .filter(Boolean)
    .map((r) => {
      const [hash, subject, author] = r.split(FIELD);
      return { hash, subject, author };
    });
  return { list, count: Number(count.stdout.trim()) || 0 };
}

/** Commits on each side of the upstream. A branch never pushed counts every commit not on any remote branch as outgoing. */
export async function compareUpstream(dir: string): Promise<UpstreamCompare> {
  const [branch, upstream] = await Promise.all([currentBranch(dir), upstreamOf(dir)]);
  const [incoming, outgoing] = await Promise.all([
    upstream ? commitsIn(dir, ["HEAD..@{u}"]) : Promise.resolve({ list: [], count: 0 }),
    commitsIn(dir, upstream ? ["@{u}..HEAD"] : ["HEAD", "--not", "--remotes"]),
  ]);
  return { branch, upstream, incoming: incoming.list, outgoing: outgoing.list, incomingCount: incoming.count, outgoingCount: outgoing.count };
}

async function rebaseInProgress(dir: string): Promise<boolean> {
  const gitDir = path.resolve(dir, (await git(dir, ["rev-parse", "--git-dir"], 10_000)).stdout.trim());
  return fs.existsSync(path.join(gitDir, "rebase-merge")) || fs.existsSync(path.join(gitDir, "rebase-apply"));
}

export interface RebaseResult {
  output: string;
  /** Where the branch was before, for Undo. */
  before: string;
  after: string;
}

/**
 * Replay unpushed commits on top of the upstream (git pull --rebase). Refuses
 * with uncommitted changes or local merge commits. If it stops for any reason
 * (a conflict, a commit that can't be signed), it's aborted so the branch is
 * exactly as it was, and the error says why.
 */
export async function rebaseOnUpstream(dir: string): Promise<RebaseResult> {
  if (!(await upstreamOf(dir))) throw new GitError("This branch has never been pushed, so there's nothing to rebase onto. Push it instead.");
  const changed = await trackedChanges(dir);
  if (changed) throw new GitError(`Commit or stash your ${changed === 1 ? "change" : `${changed} changes`} first, then rebase.`);
  if ((await git(dir, ["rev-list", "--merges", "@{u}..HEAD"], 10_000)).stdout.trim()) {
    throw new GitError("Your local commits include a merge, which a rebase would flatten. Merge in a terminal instead.");
  }
  const before = await head(dir);
  try {
    const { stdout, stderr } = await git(dir, ["pull", "--rebase", "--no-autostash"], 120_000);
    return { output: summary(stdout, stderr) || "Rebased", before, after: await head(dir) };
  } catch (e) {
    if (!(await rebaseInProgress(dir))) throw e;
    const conflicts = (await git(dir, ["diff", "--name-only", "--diff-filter=U"], 10_000).catch(() => ({ stdout: "" }))).stdout.split("\n").filter(Boolean);
    await git(dir, ["rebase", "--abort"], 30_000);
    throw new GitError(
      conflicts.length
        ? `Stopped on conflicts in ${conflicts.join(", ")}, so nothing changed. Rebase in your editor or a terminal to resolve them.`
        : `The rebase stopped (${(e as Error).message}), so nothing changed.`
    );
  }
}

/** A push rejection in words: a protected branch, or a remote that moved on. */
export function explainPushError(message: string): string {
  if (/protected branch|GH006|GH013|cannot be pushed|refusing to allow|pre-receive hook declined/i.test(message)) {
    return `The remote doesn't allow pushing straight to this branch. Push a new branch and open a pull request instead. (${message})`;
  }
  if (/non-fast-forward|fetch first|\[rejected\]|updates were rejected/i.test(message)) {
    return `The remote has commits you don't have yet. Rebase, then push. (${message})`;
  }
  return message;
}

/** git push, never forced. A branch never pushed goes to origin (else the first remote) and starts tracking it. */
export async function pushBranch(dir: string): Promise<string> {
  if (!(await currentBranch(dir))) throw new GitError("HEAD isn't on a branch, so there's nothing to push.");
  const upstream = await upstreamOf(dir);
  let args = ["push"];
  if (!upstream) {
    const remotes = (await git(dir, ["remote"], 10_000)).stdout.split("\n").map((r) => r.trim()).filter(Boolean);
    const remote = remotes.includes("origin") ? "origin" : remotes[0];
    if (!remote) throw new GitError("This repository has no remote to push to.");
    args = ["push", "--set-upstream", remote, "HEAD"];
  }
  try {
    const { stdout, stderr } = await git(dir, args, 120_000);
    return summary(stdout, stderr) || "Pushed";
  } catch (e) {
    throw new GitError(explainPushError((e as Error).message));
  }
}

/**
 * Put the branch back where it was before a rebase: only if it hasn't moved
 * since, the working tree is clean, and `before` is in its recent reflog.
 */
export async function undoRebase(dir: string, before: string, after: string): Promise<string> {
  if (!SHA.test(before) || !SHA.test(after)) throw new GitError("Those aren't commits from a rebase here.");
  if ((await head(dir)) !== after) throw new GitError("The branch has moved since the rebase, so it can't be undone here. Use git reflog in a terminal.");
  if (await trackedChanges(dir)) throw new GitError("Commit or stash your changes first, then undo.");
  const recent = (await git(dir, ["reflog", "--format=%H", "-n", "100"], 10_000)).stdout.split("\n");
  if (!recent.includes(before)) throw new GitError("That commit isn't in this branch's recent history, so it can't be restored here.");
  await git(dir, ["reset", "--hard", before], 30_000);
  return `Back to ${before.slice(0, 7)}, as before the rebase`;
}

const FIELD = "\x1f"; // unit separator: can't appear in refs or subjects
const RECORD = "\x1e";

function parseTrack(track: string): Pick<BranchSummary, "ahead" | "behind" | "gone"> {
  return {
    ahead: Number(track.match(/ahead (\d+)/)?.[1] ?? 0),
    behind: Number(track.match(/behind (\d+)/)?.[1] ?? 0),
    gone: track === "gone",
  };
}

export async function gitHistory(dir: string): Promise<GitHistory> {
  const [log, branches, stashes, unpushed] = await Promise.all([
    git(dir, ["log", `-${COMMITS}`, `--format=%H${FIELD}%s${FIELD}%an${FIELD}%aI${RECORD}`], 10_000)
      .then((r) => r.stdout)
      .catch(() => ""), // a repo with no commits yet
    git(
      dir,
      [
        "for-each-ref",
        "--sort=-committerdate",
        `--format=%(refname:short)${FIELD}%(upstream:short)${FIELD}%(upstream:track,nobracket)${FIELD}%(committerdate:iso-strict)${FIELD}%(HEAD)`,
        "refs/heads",
      ],
      10_000
    ).then((r) => r.stdout),
    git(dir, ["stash", "list", `--format=%gs${FIELD}%cI`], 10_000)
      .then((r) => r.stdout)
      .catch(() => ""),
    // Commits on HEAD that its upstream doesn't have. Fails when there's no upstream.
    git(dir, ["rev-list", "@{upstream}..HEAD"], 10_000)
      .then((r) => new Set(r.stdout.split("\n").filter(Boolean)))
      .catch(() => null),
  ]);

  return {
    commits: log
      .split(RECORD)
      .map((r) => r.trim())
      .filter(Boolean)
      .map((record) => {
        const [hash, subject, author, date] = record.split(FIELD);
        return { hash, subject, author, date, pushed: unpushed ? !unpushed.has(hash) : null };
      }),
    branches: branches
      .split("\n")
      .filter(Boolean)
      .map((line) => {
        const [name, upstream, track, date, head] = line.split(FIELD);
        return {
          name,
          current: head === "*",
          upstream: upstream || null,
          ...parseTrack(track),
          lastCommitDate: date,
        };
      }),
    stashes: stashes
      .split("\n")
      .filter(Boolean)
      .map((line, index) => {
        const [message, date] = line.split(FIELD);
        return { index, message, date };
      }),
  };
}
