"use client";

import { useEffect, useState } from "react";
import type { CleanupSummary } from "@/lib/types";

/*
 * The Cleanup page's totals for the Dashboard's tile. Measuring project
 * folders is slow the first time, so the answer is kept for a few minutes
 * across visits to the Dashboard; Cleanup and Archived forget it whenever
 * they change something.
 */

const FRESH_MS = 5 * 60_000;
let kept: { at: number; data: CleanupSummary } | null = null;
let pending: Promise<CleanupSummary> | null = null;

/** Drop the kept totals, so the next Dashboard visit measures again. */
export function forgetCleanupSummary() {
  kept = null;
}

function load(): Promise<CleanupSummary> {
  pending ??= fetch("/api/cleanup?section=summary")
    .then(async (res) => {
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error ?? `Request failed (${res.status})`);
      kept = { at: Date.now(), data: body as CleanupSummary };
      return kept.data;
    })
    .finally(() => {
      pending = null;
    });
  return pending;
}

/** Start measuring in the background (the app shell calls this soon after the app opens), so Cleanup and the tile open with numbers. */
export function prefetchCleanupSummary() {
  if (!kept && !pending) load().catch(() => {});
}

export function useCleanupSummary(): { data: CleanupSummary | null; error: string | null } {
  const [state, setState] = useState<{ data: CleanupSummary | null; error: string | null }>(() => ({ data: kept?.data ?? null, error: null }));
  useEffect(() => {
    if (kept && Date.now() - kept.at < FRESH_MS) return;
    let live = true;
    load().then(
      (data) => live && setState({ data, error: null }),
      (e: Error) => live && setState((s) => ({ data: s.data, error: e.message }))
    );
    return () => {
      live = false;
    };
  }, []);
  return state;
}
