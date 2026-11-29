import fs from "fs";
import path from "path";
import { git, GitError } from "./gitinfo";
import type { CleanupBranch, CleanupGitProject, CleanupResult, CleanupStash } from "./types";

/*
 * Git's leftovers for the Cleanup page, per project: local branches already
 * merged into the default branch (here or on its remote), branches whose
 * remote branch was deleted ("gone", usually a squash-merged pull request),
 * and stashes. Never the checked-out branch, the default branch, a branch
 * checked out in another worktree, or long-lived names like develop.
 * Removing re-reads them and only removes what still qualifies.
 */

const FIELD = "\x1f";
const T = 10_000;
/** Branches that are meant to live on, merged or not. */
const KEEP = new Set(["main", "master", "trunk", "develop", "development", "dev", "staging", "production", "release", "gh-pages"]);
/** Default branch names to try when the remote doesn't say. */
const DEFAULTS = ["main", "master", "trunk", "develop"];

interface Head {
  name: string;
  gone: boolean;
  date: string;
  current: boolean;
}

export function parseHeads(stdout: string): Head[] {
  return stdout
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [name, track, date, head] = line.split(FIELD);
      return { name, gone: track === "gone", date, current: head === "*" };
    });
}

export function parseStashes(stdout: string): CleanupStash[] {
  return stdout
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [sha, message, date] = line.split(FIELD);
      return { sha, message, date };
    });
}

/** Branches checked out in any worktree (`git worktree list --porcelain`). */
export function parseWorktreeBranches(stdout: string): Set<string> {
  return new Set([...stdout.matchAll(/^branch refs\/heads\/(.+)$/gm)].map((m) => m[1]));
}

const lines = (s: string) => s.split("\n").map((l) => l.trim()).filter(Boolean);

/** The project's leftovers; empty for a repo with no commits or one git can't read. */
export async function gitLeftovers(project: string, dir: string): Promise<CleanupGitProject> {
  const [headsOut, originHead, worktrees, stashesOut] = await Promise.all([
    git(dir, ["for-each-ref", `--format=%(refname:short)${FIELD}%(upstream:track,nobracket)${FIELD}%(committerdate:iso-strict)${FIELD}%(HEAD)`, "refs/heads"], T).then((r) => r.stdout),
    git(dir, ["symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD"], T).then((r) => r.stdout.trim(), () => ""),
    git(dir, ["worktree", "list", "--porcelain"], T).then((r) => r.stdout, () => ""),
    git(dir, ["stash", "list", `--format=%H${FIELD}%gs${FIELD}%cI`], T).then((r) => r.stdout, () => ""),
  ]);
  const heads = parseHeads(headsOut);
  const names = new Set(heads.map((h) => h.name));
  // origin/HEAD names the default branch ("origin/main"); else the usual names, if one exists here.
  const fromRemote = originHead.includes("/") ? originHead.slice(originHead.indexOf("/") + 1) : "";
  const base = (fromRemote && names.has(fromRemote) ? fromRemote : DEFAULTS.find((n) => names.has(n))) ?? null;
  const remoteBase = originHead || (base ? await git(dir, ["rev-parse", "--verify", "--quiet", `refs/remotes/origin/${base}`], T).then(() => `origin/${base}`, () => "") : "");

  // Merged into the default branch here, or into its remote (merged on GitHub, pulled or not).
  const merged = new Set<string>();
  for (const into of [base, remoteBase].filter(Boolean) as string[]) {
    const out = await git(dir, ["for-each-ref", "--format=%(refname:short)", "--merged", into, "refs/heads"], T).then((r) => r.stdout, () => "");
    for (const n of lines(out)) merged.add(n);
  }

  const busy = parseWorktreeBranches(worktrees);
  const branches: CleanupBranch[] = [];
  for (const h of heads) {
    if (h.current || h.name === base || KEEP.has(h.name) || busy.has(h.name)) continue;
    if (base && merged.has(h.name)) branches.push({ name: h.name, kind: "merged", lastCommitDate: h.date });
    else if (h.gone) branches.push({ name: h.name, kind: "gone", lastCommitDate: h.date });
  }
  branches.sort((a, b) => a.lastCommitDate.localeCompare(b.lastCommitDate));
  return { project, base, branches, stashes: parseStashes(stashesOut) };
}

/** Runs `fn` over `items`, `limit` at a time, in order. */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

/** Every git project's leftovers, leaving out projects with none. */
export async function allGitLeftovers(projects: { name: string; dir: string }[]): Promise<CleanupGitProject[]> {
  const repos = projects.filter((p) => fs.existsSync(path.join(p.dir, ".git")));
  const found = await mapLimit(repos, 8, (p) => gitLeftovers(p.name, p.dir).catch(() => null));
  return found.filter((p): p is CleanupGitProject => !!p && (p.branches.length > 0 || p.stashes.length > 0));
}

const message = (e: unknown) => (e instanceof GitError ? e.message : (e as Error).message);

/**
 * Deletes the asked branches that are still merged or gone (with -D: merged
 * ones are already in the default branch, and a gone one was confirmed on
 * the page), then drops the asked stashes, found by commit, last first so
 * the rest keep their places.
 */
export async function removeGitLeftovers(project: string, dir: string, branches: string[], stashes: string[]): Promise<CleanupResult> {
  const now = await gitLeftovers(project, dir);
  const result: CleanupResult = { removed: 0, failed: [] };
  const deletable = new Set(now.branches.map((b) => b.name));
  for (const name of branches) {
    if (!deletable.has(name)) {
      result.failed.push({ item: `${project}: ${name}`, error: "Not merged or gone any more, so it was kept" });
      continue;
    }
    try {
      await git(dir, ["branch", "-D", name], T);
      result.removed += 1;
    } catch (e) {
      result.failed.push({ item: `${project}: ${name}`, error: message(e) });
    }
  }

  const index = new Map(now.stashes.map((s, i) => [s.sha, i]));
  const label = (sha: string) => `${project}: stash ${now.stashes.find((s) => s.sha === sha)?.message ?? sha.slice(0, 7)}`;
  for (const sha of stashes.filter((s) => !index.has(s))) result.failed.push({ item: label(sha), error: "That stash isn't there any more" });
  const drops = [...new Set(stashes.filter((s) => index.has(s)))].sort((a, b) => index.get(b)! - index.get(a)!);
  for (const sha of drops) {
    try {
      await git(dir, ["stash", "drop", `stash@{${index.get(sha)}}`], T);
      result.removed += 1;
    } catch (e) {
      result.failed.push({ item: label(sha), error: message(e) });
    }
  }
  return result;
}
