/*
 * Cleanup's reads, kept: measuring project folders takes seconds and Docker's
 * disk report a second or two, so the page (and the Dashboard's tile) get the
 * last answer at once and a newer one is fetched in the background when it's
 * old. Concurrent readers share one read. A removal stores what it read back;
 * archiving marks the reads it changes as old.
 */

export type CachedSection = "docker" | "git" | "disk";

/** How old an answer can be before the next read starts a new one in the background. */
const STALE_MS: Record<CachedSection, number> = { docker: 60_000, git: 60_000, disk: 10 * 60_000 };

interface Entry {
  at: number;
  data: unknown;
  pending: Promise<unknown> | null;
}

const entries = new Map<CachedSection, Entry>();
const entry = (section: CachedSection): Entry => {
  let e = entries.get(section);
  if (!e) {
    e = { at: 0, data: undefined, pending: null };
    entries.set(section, e);
  }
  return e;
};

export interface Cached<T> {
  data: T;
  /** When it was read. */
  at: number;
  /** A newer read is under way. */
  refreshing: boolean;
}

/**
 * The section's last answer, reading it first if there's none or `fresh` is
 * asked for. `load(remeasure)` reads it; `remeasure` is true when the answer
 * is being renewed rather than read for the first time.
 */
export async function cachedRead<T>(section: CachedSection, load: (remeasure: boolean) => Promise<T>, { fresh = false, now = Date.now } = {}): Promise<Cached<T>> {
  const e = entry(section);
  const start = (remeasure: boolean) => {
    e.pending ??= load(remeasure)
      .then((data) => {
        e.data = data;
        e.at = now();
        return data;
      })
      .finally(() => {
        e.pending = null;
      });
    return e.pending as Promise<T>;
  };
  if (fresh || e.data === undefined) {
    const data = await start(fresh);
    return { data, at: e.at, refreshing: false };
  }
  if (now() - e.at > STALE_MS[section]) start(true).catch(() => {});
  return { data: e.data as T, at: e.at, refreshing: e.pending !== null };
}

/** Keep `data` as the section's answer (what a removal read back). */
export function storeRead(section: CachedSection, data: unknown, now = Date.now()) {
  const e = entry(section);
  e.data = data;
  e.at = now;
}

/** Mark answers as old, so the next read renews them in the background. */
export function markStale(...sections: CachedSection[]) {
  for (const s of sections) entry(s).at = 0;
}

/** Forget everything (tests). */
export function clearReads() {
  entries.clear();
}
