import type { WorkEntry } from "@/lib/types";

/*
 * The Activity page's feed, from /api/work?everyone=1: commits by local day,
 * newest day first, and within a day by project, the project with the latest
 * commit first. Pure, so it's tested without the page.
 */

export interface FeedProject {
  project: string;
  /** Branches its commits that day came from, most commits first. */
  branches: string[];
  /** Newest first. */
  commits: WorkEntry[];
}

export interface FeedDay {
  /** Local calendar day, YYYY-MM-DD. */
  key: string;
  label: string;
  commits: number;
  projects: FeedProject[];
}

/** The local calendar day of a timestamp, as YYYY-MM-DD. */
export function localDay(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** "Today", "Yesterday", else the weekday and date (with the year when it isn't this year's). */
export function dayLabel(key: string, now: Date = new Date()): string {
  const [y, m, d] = key.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const days = Math.round((today.getTime() - date.getTime()) / 86_400_000);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  return date.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric", ...(y !== now.getFullYear() ? { year: "numeric" } : {}) });
}

/** Commits grouped by day, then by project. */
export function feedDays(entries: WorkEntry[], now: Date = new Date()): FeedDay[] {
  const sorted = [...entries].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const days = new Map<string, Map<string, WorkEntry[]>>();
  for (const e of sorted) {
    const key = localDay(e.at);
    const day = days.get(key) ?? new Map<string, WorkEntry[]>();
    day.set(e.project, [...(day.get(e.project) ?? []), e]);
    days.set(key, day);
  }
  return [...days].map(([key, projects]) => ({
    key,
    label: dayLabel(key, now),
    commits: [...projects.values()].reduce((n, c) => n + c.length, 0),
    // A Map keeps insertion order: the project whose newest commit came first leads.
    projects: [...projects].map(([project, commits]) => ({ project, branches: branchesOf(commits), commits })),
  }));
}

function branchesOf(commits: WorkEntry[]): string[] {
  const counts = new Map<string, number>();
  for (const c of commits) if (c.branch) counts.set(c.branch, (counts.get(c.branch) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([b]) => b);
}

/** Search over message, project, branch, author and hash. */
export function matchesEntry(e: WorkEntry, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [e.subject, e.project, e.branch, e.author, e.hash].some((s) => s?.toLowerCase().includes(q));
}

/** Everyone in the log, most commits first; yours marked. */
export function activityAuthors(entries: WorkEntry[]): { name: string; commits: number; mine: boolean }[] {
  const all = new Map<string, { name: string; commits: number; mine: boolean }>();
  for (const e of entries) {
    if (!e.author) continue;
    const a = all.get(e.author) ?? { name: e.author, commits: 0, mine: false };
    a.commits += 1;
    a.mine ||= !!e.mine;
    all.set(e.author, a);
  }
  return [...all.values()].sort((a, b) => b.commits - a.commits || a.name.localeCompare(b.name));
}
