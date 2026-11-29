import { execFile } from "child_process";
import fs from "fs";
import path from "path";
import { promisify } from "util";
import { projectFolders } from "./overview";
import type { WorkEntry, WorkLog } from "./types";

// Commits across every project: `git log` on each repo's local branches. For
// the Dashboard's calendar, only yours (by the author email git is set up with
// there, else every commit); for the Activity page, everyone's, with yours
// marked. Fixed arguments; a request decides only how many days back (a
// bounded number) and whether it wants everyone.

const run = promisify(execFile);
const TTL_MS = 60_000;
export const DEFAULT_DAYS = 120;
export const MAX_DAYS = 366;
/** Per repo, so one busy repo can't crowd out the rest. */
const PER_REPO = 500;
const SEP = "\x1f";

const git = (dir: string, args: string[]) => run("git", ["-C", dir, ...args], { timeout: 15_000, maxBuffer: 10 * 1024 * 1024, windowsHide: true });

async function config(dir: string, key: string): Promise<string> {
  try {
    return (await git(dir, ["config", key])).stdout.trim();
  } catch {
    return "";
  }
}

// Hash, author date, author name and email (.mailmap applied), the branch git reached it from, and the subject last (it may hold anything).
const FORMAT = ["%h", "%aI", "%aN", "%aE", "%S", "%s"].join(SEP);

/** `git log --format=FORMAT` output as entries; `me` marks yours (by email, else by name when no email is set). */
export function parseLog(project: string, stdout: string, me: { name: string; email: string }): WorkEntry[] {
  const email = me.email.toLowerCase();
  return stdout
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [hash, at, author = "", authorEmail = "", source = "", ...subject] = line.split(SEP);
      const mine = email ? authorEmail.toLowerCase() === email : !!me.name && author === me.name;
      const branch = source.replace(/^refs\/heads\//, "") || undefined;
      return { project, hash, at, subject: subject.join(SEP), author: author || authorEmail, mine, ...(branch ? { branch } : {}) };
    })
    .filter((e) => e.hash && !Number.isNaN(Date.parse(e.at)));
}

/** One repo's commits since `since`, yours or everyone's; empty when it isn't a repo or git fails. */
async function repoLog(project: string, dir: string, since: string, everyone: boolean): Promise<WorkEntry[]> {
  if (!fs.existsSync(path.join(dir, ".git"))) return [];
  const [name, email] = await Promise.all([config(dir, "user.name"), config(dir, "user.email")]);
  const args = ["log", "--branches", "--no-merges", `--since=${since}`, `--max-count=${PER_REPO}`, `--format=${FORMAT}`];
  // --fixed-strings: an email is matched as written, not as a regular expression.
  if (email && !everyone) args.push("--fixed-strings", `--author=${email}`);
  try {
    return parseLog(project, (await git(dir, args)).stdout, { name, email });
  } catch {
    return [];
  }
}

/** A day count from a request: whole, 1 to MAX_DAYS; anything else is the default. */
export function parseDays(value: unknown): number {
  const n = typeof value === "string" && /^\d{1,4}$/.test(value) ? Number(value) : NaN;
  return Number.isInteger(n) && n >= 1 ? Math.min(n, MAX_DAYS) : DEFAULT_DAYS;
}

// One reading per question (days × everyone), each kept for a minute.
const cache = new Map<string, { at: number; value: WorkLog }>();

/**
 * Commits from the last `days` days across every project, newest first: yours,
 * or with `everyone` all of them (yours marked `mine`). Cached for a minute
 * unless `fresh`.
 */
export async function workLog({ days = DEFAULT_DAYS, fresh = false, everyone = false } = {}): Promise<WorkLog> {
  const key = `${days}:${everyone}`;
  const hit = cache.get(key);
  if (!fresh && hit && Date.now() - hit.at < TTL_MS) return hit.value;
  const since = new Date(Date.now() - days * 24 * 60 * 60_000).toISOString();
  const logs = await Promise.all(projectFolders().map((p) => repoLog(p.name, p.dir, since, everyone)));
  const entries = logs.flat().sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const value = { since, entries, generatedAt: new Date().toISOString() };
  cache.set(key, { at: Date.now(), value });
  return value;
}
