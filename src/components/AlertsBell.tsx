"use client";

import { useState } from "react";
import { Bell } from "lucide-react";
import { Popover } from "@heroui/react";
import DoNext from "./DoNext";
import type { Ctx, Item } from "./model";
import { Button } from "./ui";
import { usePorts } from "./usePorts";

/** The panel's list: the Dashboard's, with ports read only while it's open. */
function Panel({ ctx, items }: { ctx: Ctx; items: Item[] }) {
  const ports = usePorts();
  return <DoNext ctx={ctx} items={items} ports={ports} flat />;
}

/**
 * Alerts, in the top bar: a bell with how many projects need you (the same
 * count as the Dock badge), red when something is failing and amber when it
 * only needs a look. It's greyed out with nothing to show. It opens the
 * Dashboard's list of alerts, one line each with its fix; View all opens the
 * Alerts page. Anything in it that goes somewhere closes it.
 */
export default function AlertsBell({ ctx, items, count, active }: { ctx: Ctx; items: Item[]; count: number | undefined; active: boolean }) {
  const [open, setOpen] = useState(false);
  const failing = items.some((i) => i.state.paper === "nogo");
  const none = !count;

  // Close the panel on the way to another page.
  const leaving =
    <A extends unknown[]>(go: (...args: A) => void) =>
    (...args: A) => {
      setOpen(false);
      go(...args);
    };
  const panelCtx: Ctx = {
    ...ctx,
    actions: { ...ctx.actions, open: leaving(ctx.actions.open), openTab: leaving(ctx.actions.openTab), go: leaving(ctx.actions.go), showCi: leaving(ctx.actions.showCi) },
  };

  const label = count === undefined ? "Alerts: counting" : none ? "Alerts: none" : `Alerts: ${count} ${count === 1 ? "project needs" : "projects need"} you`;
  return (
    <Popover isOpen={open} onOpenChange={setOpen}>
      <Button
        variant="plain"
        size="md"
        disabled={none && !open}
        aria-label={label}
        title={none ? undefined : "Alerts"}
        className={`relative px-2.5 ${active ? "bg-brand-soft text-brand-text" : ""}`}
      >
        <Bell aria-hidden strokeWidth={2} />
        {!none && (
          <span
            aria-hidden
            className={`absolute top-0.5 right-0 grid h-4 min-w-4 place-items-center rounded-full px-1 text-[10.5px] leading-none font-semibold tabular-nums ring-2 ring-sidebar ${
              failing ? "bg-bad-dot text-white" : "bg-warn-dot text-black/80"
            }`}
          >
            {count! > 99 ? "99+" : count}
          </span>
        )}
      </Button>
      <Popover.Content placement="bottom end" className="w-[30rem] max-w-[calc(100vw-1rem)] overflow-hidden p-0">
        <Popover.Dialog aria-label="Alerts" className="p-0 outline-none">
          <Panel ctx={panelCtx} items={items} />
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  );
}
