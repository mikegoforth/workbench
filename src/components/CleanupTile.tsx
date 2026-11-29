"use client";

import { BrushCleaning } from "lucide-react";
import { formatBytes, plural } from "@/lib/format";
import type { RecentProject } from "@/lib/types";
import type { Ctx } from "./model";
import { staleProjects } from "./stale";
import { Tile, TileFigure } from "./tiles";
import { useCleanupSummary } from "./useCleanupSummary";

/**
 * The Dashboard's Cleanup tile: how much space you can reclaim, as a counter
 * beside Alerts and Pull requests. A square where the grid is 6 across; 2:1
 * where it's narrower, with Docker and folders split out and the git leftovers,
 * stale and archived counts. The tile opens Cleanup.
 */
export default function CleanupTile({ ctx, recent }: { ctx: Ctx; recent: RecentProject[] }) {
  const { data, error } = useCleanupSummary();
  const stale = staleProjects(ctx.items, recent).length;
  // "41.9 GiB": the number big, the unit small.
  const [value, unit] = data ? formatBytes(data.bytes).split(" ") : [];
  const said = data ? `${formatBytes(data.bytes)} reclaimable` : error ? `couldn't measure: ${error}` : "measuring";
  return (
    <Tile span="col-span-2 @5xl:col-span-1" icon={BrushCleaning} title="Cleanup" onOpen={() => ctx.actions.go("cleanup")} label={`Cleanup: ${said}. Open Cleanup`}>
      {data ? (
        <>
          <TileFigure value={value} unit={unit} caption="reclaimable" />
          {/* Where the tile is 2:1 there's room for the split. */}
          <span className="mt-1 block truncate text-[12.5px] text-fg-3 @5xl:hidden">
            Docker {data.docker === null ? "not running" : formatBytes(data.docker)} · Folders {formatBytes(data.folders)} · {plural(data.gitItems, "git leftover")} · {stale} stale
            {data.archives > 0 && ` · ${data.archives} archived`}
          </span>
        </>
      ) : (
        <TileFigure value="–" caption={error ? "Couldn't measure" : "Measuring…"} />
      )}
    </Tile>
  );
}
