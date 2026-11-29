import { olderThan } from "@/lib/format";
import type { RecentProject } from "@/lib/types";
import type { Item } from "./model";

/** No commits (and not opened here) for this long: a stale project. */
export const STALE_MS = 90 * 86_400_000;

/**
 * Cleanup's stale projects, oldest first: git projects with no commit in 3
 * months that aren't hidden, aren't running and weren't opened here lately.
 * The Dashboard's Cleanup tile counts them the same way.
 */
export function staleProjects(items: Item[], recent: RecentProject[], now = Date.now()): Item[] {
  const openedLately = (name: string) => recent.some((r) => r.name === name && !olderThan(r.at, STALE_MS, now));
  return items
    .filter(({ project: p, state }) => !p.hidden && p.isGitRepo && p.lastCommitDate && state.bay !== "running" && olderThan(p.lastCommitDate, STALE_MS, now) && !openedLately(p.name))
    .sort((a, b) => (a.project.lastCommitDate ?? "").localeCompare(b.project.lastCommitDate ?? ""));
}
