import { execFile } from "child_process";
import fs from "fs";
import path from "path";
import { promisify } from "util";
import { projectFolders } from "./overview";
import type { WorkEntry, WorkLog } from "./types";

// Your commits across every project, for the Dashboard's calendar: `git log` on
// each repo's local branches, by the author email git is set up with there
// (else every commit). Fixed arguments; the only thing a request decides is how
// many days back, as a bounded number.

const run = promisify(execFile);
const TTL_MS = 60_000;
export const DEFAULT_DAYS = 120;
export const MAX_DAYS = 366;
/** Per repo, so one busy repo can't crowd out the rest. */
const PER_REPO = 500;
const SEP = "\x1f";

const git = (dir: string, args: string[]) => run("git", ["-C", dir, ...args], { timeout: 15_000, maxBuffer: 10 * 1024 * 1024, windowsHide: true });

async function authorEmail(dir: string): Promise<string | null> {
  try {
    return (await git(dir, ["config", "user.email"])).stdout.trim() || null;
  } catch {
    return null;
  }
}

/** One repo's commits since `since`, by you; empty when it isn't a repo or git fails. */
async function repoLog(project: string, dir: string, since: string): Promise<WorkEntry[]> {
  if (!fs.existsSync(path.join(dir, ".git"))) return [];
  const email = await authorEmail(dir);
  const args = ["log", "--branches", "--no-merges", `--since=${since}`, `--max-count=${PER_REPO}`, `--format=%h${SEP}%aI${SEP}%s`];
  // --fixed-strings: an email is matched as written, not as a regular expression.
  if (email) args.push("--fixed-strings", `--author=${email}`);
  try {
    const { stdout } = await git(dir, args);
    return stdout
      .split("\n")
      .filter(Boolean)
      .map((line) => {
        const [hash, at, ...subject] = line.split(SEP);
        return { project, hash, at, subject: subject.join(SEP) };
      })
      .filter((e) => e.hash && !Number.isNaN(Date.parse(e.at)));
  } catch {
    return [];
  }
}

/** A day count from a request: whole, 1 to MAX_DAYS; anything else is the default. */
export function parseDays(value: unknown): number {
  const n = typeof value === "string" && /^\d{1,4}$/.test(value) ? Number(value) : NaN;
  return Number.isInteger(n) && n >= 1 ? Math.min(n, MAX_DAYS) : DEFAULT_DAYS;
}

let cache: { days: number; at: number; value: WorkLog } | null = null;

/** Your commits from the last `days` days across every project, newest first. Cached for a minute unless `fresh`. */
export async function workLog({ days = DEFAULT_DAYS, fresh = false } = {}): Promise<WorkLog> {
  if (!fresh && cache && cache.days === days && Date.now() - cache.at < TTL_MS) return cache.value;
  const since = new Date(Date.now() - days * 24 * 60 * 60_000).toISOString();
  const logs = await Promise.all(projectFolders().map((p) => repoLog(p.name, p.dir, since)));
  const entries = logs.flat().sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const value = { since, entries, generatedAt: new Date().toISOString() };
  cache = { days, at: Date.now(), value };
  return value;
}
