"use client";

import { BrushCleaning, LoaderCircle } from "lucide-react";
import { formatBytes, plural } from "@/lib/format";
import type { RecentProject } from "@/lib/types";
import { Card, TextButton } from "./ui";
import type { Ctx } from "./model";
import { staleProjects } from "./stale";
import { useCleanupSummary } from "./useCleanupSummary";

/** The Dashboard's Cleanup tile: what can be freed, in a few lines, with a way in. */
export default function CleanupTile({ ctx, recent }: { ctx: Ctx; recent: RecentProject[] }) {
  const { data, error } = useCleanupSummary();
  const stale = staleProjects(ctx.items, recent).length;
  const go = ctx.actions.go;
  return (
    <Card aria-labelledby="dash-cleanup" className="px-5 py-4">
      <div className="flex items-center gap-2">
        <BrushCleaning aria-hidden size={16} strokeWidth={2} className="shrink-0 text-fg-3" />
        <h2 id="dash-cleanup" className="min-w-0 flex-1 text-[14px] font-medium text-fg">
          Cleanup
        </h2>
        <TextButton onClick={() => go("cleanup")}>Review</TextButton>
      </div>
      {data ? (
        <>
          <p className="mt-2 text-fg">
            <span className="text-[24px] leading-tight">{formatBytes(data.bytes)}</span> <span className="text-[13px] text-fg-3">reclaimable</span>
          </p>
          <p className="mt-1 text-[12.5px] text-fg-2">
            Docker {data.docker === null ? "not running" : formatBytes(data.docker)} · Folders {formatBytes(data.folders)}
          </p>
          <p className="mt-0.5 text-[12.5px] text-fg-3">
            {plural(data.gitItems, "git leftover")} · {stale} stale
            {data.archives > 0 && (
              <>
                {" · "}
                <button type="button" onClick={() => go("archived")} className="text-brand-text hover:underline">
                  {data.archives} archived
                </button>
              </>
            )}
          </p>
        </>
      ) : error ? (
        <p className="mt-2 text-[13px] text-fg-3">Couldn&apos;t measure: {error}</p>
      ) : (
        <p className="mt-2 flex items-center gap-2 text-[13px] text-fg-3">
          <LoaderCircle aria-hidden size={15} className="animate-spin" />
          Measuring…
        </p>
      )}
    </Card>
  );
}
