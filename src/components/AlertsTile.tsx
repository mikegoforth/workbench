"use client";

import { Bell, Check } from "lucide-react";
import { plural } from "@/lib/format";
import type { Item } from "./model";
import { Tile, TileFigure } from "./tiles";

/**
 * The Dashboard's Alerts tile (1:1): how many projects need you (the bell's and
 * the Dock badge's number), red when something is failing and amber when
 * something only needs a look, with the split underneath; a check and "All
 * clear" at zero. The list itself is in the top bar's bell; the tile opens the
 * Alerts page.
 */
export default function AlertsTile({ items, counting, onOpen }: { items: Item[]; counting: boolean; onOpen: () => void }) {
  const open = items.filter((i) => !i.state.parked);
  const parked = items.length - open.length;
  const failing = open.filter((i) => i.state.paper === "nogo").length;
  const waiting = open.length - failing;
  const tone = counting ? "neutral" : failing > 0 ? "bad" : open.length > 0 ? "warn" : "ok";

  const split = counting
    ? "Counting…"
    : open.length === 0
      ? parked > 0
        ? `${plural(parked, "project")} parked`
        : "Nothing needs you"
      : [failing > 0 && `${failing} failing`, waiting > 0 && `${waiting} to look at`].filter(Boolean).join(" · ");
  const said = counting ? "counting" : open.length === 0 ? `all clear, ${split}` : `${plural(open.length, "project")} ${open.length === 1 ? "needs" : "need"} you, ${split}`;

  return (
    <Tile icon={tone === "ok" ? Check : Bell} title="Alerts" tone={tone} onOpen={onOpen} label={`Alerts: ${said}. Open Alerts`}>
      {tone === "ok" ? <TileFigure value="All clear" caption={split} tone="ok" word /> : <TileFigure value={counting ? "–" : open.length} caption={split} tone={tone} />}
    </Tile>
  );
}
