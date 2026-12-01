"use client";

import { useId, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

/*
 * Dashboard tiles: widgets on a grid of square cells. A tile's size is how many
 * cells it spans, written width:height like a screen's ratio: 1:1 is a square,
 * 2:1 two squares side by side, 3:1 three, 2:2 a big square, 4:2 a wide panel.
 * The grid is 6 cells across when it's wide, 4 when it's medium and 2 when it's
 * narrow (by its own width, not the window's); a tile wider than the grid takes
 * the whole row. Later tiles fill gaps left by earlier ones (dense flow).
 */

export type TileTone = "neutral" | "ok" | "warn" | "bad";

const W = { 1: "col-span-1", 2: "col-span-2", 3: "col-span-2 @lg:col-span-3", 4: "col-span-2 @lg:col-span-4" } as const;
const H = { 1: "row-span-1", 2: "row-span-2", 3: "row-span-3" } as const;
const RING: Record<TileTone, string> = { neutral: "bg-hover text-fg-3", ok: "bg-ok-soft text-ok", warn: "bg-warn-soft text-warn", bad: "bg-bad-soft text-bad" };
const INK: Record<TileTone, string> = { neutral: "text-fg", ok: "text-ok", warn: "text-warn", bad: "text-bad" };

/** The grid tiles sit on. Rows are as tall as a column is wide (container units), so every cell is square. */
export function TileGrid({ label, children, className = "" }: { label?: string; children: ReactNode; className?: string }) {
  return (
    <div className={`@container ${className}`}>
      <div
        role={label ? "group" : undefined}
        aria-label={label}
        className="grid grid-flow-dense auto-rows-[calc((100cqw_-_1rem)/2)] grid-cols-2 gap-4 @lg:auto-rows-[calc((100cqw_-_3rem)/4)] @lg:grid-cols-4 @5xl:auto-rows-[calc((100cqw_-_5rem)/6)] @5xl:grid-cols-6"
      >
        {children}
      </div>
    </div>
  );
}

/**
 * One tile: an icon in a tinted circle, a title and an optional action across
 * the top (no title: no top row; give it a `label`), then its content. With `onOpen` the whole tile is one button (for a
 * counter that leads somewhere; it can't hold other controls); without, it's a
 * titled section whose content can have its own. `bad` gives it a red edge.
 */
export function Tile({
  w = 1,
  h = 1,
  span,
  icon: Icon,
  title,
  tone = "neutral",
  action,
  onOpen,
  label,
  children,
  className = "",
}: {
  w?: 1 | 2 | 3 | 4;
  h?: 1 | 2 | 3;
  /** Grid span classes in place of w and h, for a tile whose size changes with the grid (e.g. "col-span-2 @5xl:col-span-1"). */
  span?: string;
  icon?: LucideIcon;
  title?: string;
  tone?: TileTone;
  /** Top right, beside the title; only without `onOpen`. */
  action?: ReactNode;
  onOpen?: () => void;
  /** The accessible name: with `onOpen`, say what it shows and where it goes; without a title, what it is. */
  label?: string;
  children?: ReactNode;
  className?: string;
}) {
  const id = useId();
  const frame = `${span ?? `${W[w]} ${H[h]}`} flex min-h-0 min-w-0 flex-col overflow-hidden rounded-lg border bg-surface p-4 text-left ${
    tone === "bad" ? "border-bad-line shadow-[inset_3px_0_0_var(--color-bad)]" : "border-line"
  } ${className}`;
  const icon = Icon && (
    <span className={`grid size-7 shrink-0 place-items-center rounded-full ${RING[tone]}`}>
      <Icon aria-hidden size={14} strokeWidth={2.25} />
    </span>
  );

  if (onOpen) {
    return (
      <button
        type="button"
        onClick={onOpen}
        aria-label={label}
        className={`${frame} group transition-colors hover:border-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand`}
      >
        <span className="flex min-w-0 items-center gap-2">
          {icon}
          <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-fg-2 group-hover:text-fg">{title}</span>
        </span>
        <span className="flex min-h-0 flex-1 flex-col">{children}</span>
      </button>
    );
  }
  return (
    <section aria-labelledby={title ? id : undefined} aria-label={title ? undefined : label} className={frame}>
      {title && (
        <div className="flex min-w-0 items-center gap-2">
          {icon}
          <h2 id={id} className="min-w-0 flex-1 truncate text-[13px] font-medium text-fg-2">
            {title}
          </h2>
          {action}
        </div>
      )}
      <div className="flex min-h-0 flex-1 flex-col">{children}</div>
    </section>
  );
}

/** A tile's figure, at its foot: the value, big (or a word, smaller; `unit` small after it), and a line under it. */
export function TileFigure({ value, unit, caption, tone = "neutral", word = false }: { value: ReactNode; unit?: string; caption?: ReactNode; tone?: TileTone; word?: boolean }) {
  return (
    <span className="mt-auto block min-w-0">
      <span className={`block truncate font-semibold tabular-nums ${word ? "text-[22px] leading-tight" : "text-[40px] leading-none"} ${INK[tone]}`}>
        {value}
        {unit && <span className="ml-1 text-[16px] font-medium text-fg-2">{unit}</span>}
      </span>
      {caption && <span className="mt-1.5 block truncate text-[12.5px] text-fg-3">{caption}</span>}
    </span>
  );
}
