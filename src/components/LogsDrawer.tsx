"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { ChevronUp } from "lucide-react";

// Open or closed and how tall, remembered across projects (a convenience: it works without).
const KEY = "workbench-logs-drawer";
const MIN = 140;
const STEP = 48;

function readSaved(): { open: boolean; height: number } | null {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null");
    return saved && typeof saved.open === "boolean" && typeof saved.height === "number" ? saved : null;
  } catch {
    return null;
  }
}

/** The tallest it can be: the scrolling page, less its sticky title bar and tabs, and a little room. */
function tallest(el: HTMLElement | null): number {
  const main = el?.closest("main");
  const header = main?.querySelector<HTMLElement>(".sticky")?.offsetHeight ?? 0;
  return Math.max(MIN, (main?.clientHeight ?? window.innerHeight) - header - 48);
}

/**
 * A panel along the bottom of a project's page that you open upward: click its
 * bar to open or close it, drag the bar to set its height (drag it nearly shut
 * to close it), or use the arrow keys on the bar. It stays at the bottom of the
 * window while the page scrolls; its content is only mounted while it's open.
 */
export default function LogsDrawer({
  title,
  summary,
  open,
  onOpenChange,
  children,
}: {
  title: string;
  /** A quiet note beside the title, e.g. "3 containers, 2 running". */
  summary?: ReactNode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}) {
  const bar = useRef<HTMLButtonElement>(null);
  const [height, setHeight] = useState(() => readSaved()?.height ?? 360);
  // A drag ends in a click; that click shouldn't also open or close it.
  const dragged = useRef(false);

  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify({ open, height }));
    } catch {
      // Storage blocked: it just won't be remembered.
    }
  }, [open, height]);

  const resizeTo = (h: number) => {
    if (h < MIN / 2) return onOpenChange(false);
    setHeight(Math.min(Math.max(h, MIN), tallest(bar.current)));
    if (!open) onOpenChange(true);
  };

  const onPointerDown = (e: PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    const el = e.currentTarget;
    const startY = e.clientY;
    const start = open ? height : 0;
    dragged.current = false;
    el.setPointerCapture(e.pointerId);
    const move = (ev: globalThis.PointerEvent) => {
      const dy = startY - ev.clientY;
      if (!dragged.current && Math.abs(dy) < 4) return;
      dragged.current = true;
      resizeTo(start + dy);
    };
    const end = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", end);
      el.removeEventListener("pointercancel", end);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    e.preventDefault();
    if (e.key === "ArrowUp") resizeTo(open ? height + STEP : Math.max(height, MIN));
    else if (open) resizeTo(height - STEP < MIN ? 0 : height - STEP);
  };

  return (
    <div className="sticky bottom-0 z-20 border-t border-line bg-surface shadow-[0_-8px_16px_-12px_rgb(0_0_0/0.35)]">
      <button
        ref={bar}
        type="button"
        aria-expanded={open}
        aria-controls="logs-drawer"
        aria-keyshortcuts="ArrowUp ArrowDown"
        title={open ? "Click to close, drag to resize" : "Click to open, or drag up"}
        onPointerDown={onPointerDown}
        onKeyDown={onKeyDown}
        onClick={() => {
          if (dragged.current) {
            dragged.current = false;
            return;
          }
          onOpenChange(!open);
        }}
        className="relative flex h-10 w-full cursor-ns-resize touch-none items-center gap-2 px-5 text-left text-[13px] text-fg-2 select-none hover:bg-hover sm:px-8"
      >
        {/* The grip: says it can be pulled. */}
        <span aria-hidden className="absolute top-1 left-1/2 h-1 w-9 -translate-x-1/2 rounded-full bg-line-strong" />
        <ChevronUp aria-hidden size={16} className={`shrink-0 text-fg-3 transition-transform ${open ? "rotate-180" : ""}`} />
        <span className="font-medium text-fg">{title}</span>
        {summary && <span className="min-w-0 truncate text-fg-3">{summary}</span>}
      </button>
      {open && (
        <div id="logs-drawer" style={{ height }} className="border-t border-line">
          {children}
        </div>
      )}
    </div>
  );
}

/** Whether the drawer was left open, for a page deciding how to start. */
export function drawerLeftOpen(): boolean {
  return readSaved()?.open ?? false;
}
