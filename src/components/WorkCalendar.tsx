"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Calendar } from "@heroui/react";
import { getLocalTimeZone, parseDate, today, type CalendarDate } from "@internationalized/date";
import type { WorkEntry, WorkLog } from "@/lib/types";
import type { Ctx } from "./model";
import { TextButton } from "./ui";
import { Tile } from "./tiles";

/** How far back the calendar can go: about four months of your commits. */
const DAYS = 120;
const POLL_MS = 5 * 60_000;

/** The local calendar day of a timestamp, as YYYY-MM-DD (what CalendarDate.toString() gives). */
export function dayKey(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const timeOf = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
const dayLabel = (d: CalendarDate) => d.toDate(getLocalTimeZone()).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** A scroll box, and whether it has more below its bottom edge (for the fade there). `key` re-checks when its content changes. */
function useMoreBelow(key: string) {
  const ref = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return setMore(false);
    const check = () => setMore(el.scrollHeight - el.scrollTop - el.clientHeight > 1);
    check();
    el.addEventListener("scroll", check, { passive: true });
    // The box changes height with the tile, when the grid changes how many cells it has across.
    const resize = new ResizeObserver(check);
    resize.observe(el);
    return () => {
      el.removeEventListener("scroll", check);
      resize.disconnect();
    };
  }, [key]);
  return [ref, more] as const;
}

/**
 * The Dashboard's calendar tile (4:2): a month with a dot on each day you
 * committed (across every project, from local git), and beside it the chosen
 * day's timeline of work done, earliest first, scrolling inside the tile. No
 * title: the month heading and the day line say what it is. Where the grid is
 * only 2 cells across it stacks, month over day, a row taller. Hidden projects
 * are left out.
 */
export default function WorkCalendar({ ctx }: { ctx: Ctx }) {
  const [log, setLog] = useState<WorkLog | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [day, setDay] = useState<CalendarDate>(() => today(getLocalTimeZone()));
  // The month on show follows the chosen day, so "Last work" turns the page too.
  const [focus, setFocus] = useState<CalendarDate>(day);
  const choose = (d: CalendarDate) => {
    setDay(d);
    setFocus(d);
  };

  // On load, every few minutes while the window is visible, and fresh after a rescan.
  const scannedAt = ctx.scannedAt;
  const first = useRef(true);
  useEffect(() => {
    let live = true;
    const load = (fresh: boolean) =>
      fetch(`/api/work?days=${DAYS}${fresh ? "&fresh=1" : ""}`)
        .then(async (res) => {
          if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? `Request failed (${res.status})`);
          return res.json() as Promise<WorkLog>;
        })
        .then((l) => {
          if (!live) return;
          setLog(l);
          setError(null);
        })
        .catch((e: Error) => live && setError(e.message));
    load(!first.current);
    first.current = false;
    const timer = setInterval(() => {
      if (!document.hidden) load(false);
    }, POLL_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [scannedAt]);

  const hidden = useMemo(() => new Set(ctx.items.filter((i) => i.project.hidden).map((i) => i.project.name)), [ctx.items]);
  const byDay = useMemo(() => {
    const out = new Map<string, WorkEntry[]>();
    for (const e of log?.entries ?? []) {
      if (hidden.has(e.project)) continue;
      const key = dayKey(e.at);
      out.set(key, [...(out.get(key) ?? []), e]);
    }
    return out;
  }, [log, hidden]);

  const todayDate = today(getLocalTimeZone());
  const minValue = log ? parseDate(dayKey(log.since)) : undefined;
  // The server sends newest first; a day's timeline reads earliest first.
  const entries = [...(byDay.get(day.toString()) ?? [])].reverse();
  const projects = new Set(entries.map((e) => e.project)).size;
  const lastWorked = [...byDay.keys()].sort().at(-1);

  const dayName = day.compare(todayDate) === 0 ? "Today" : dayLabel(day);
  const [feed, moreBelow] = useMoreBelow(`${day}:${entries.length}`);

  return (
    <Tile w={4} h={2} label="Work done" className="@max-lg:row-span-3">
      <div className="flex min-h-0 flex-1 flex-col gap-4 @lg:flex-row @lg:gap-5">
      <Calendar
        aria-label="Work done by day"
        value={day}
        onChange={choose}
        focusedValue={focus}
        onFocusChange={setFocus}
        maxValue={todayDate}
        minValue={minValue}
        className="mx-auto shrink-0 @lg:mx-0"
      >
        {/* HeroUI's basic layout: the month on the left, both arrows together on the right. */}
        <Calendar.Header>
          <Calendar.Heading />
          {/* slot={null}: the calendar's buttons are its arrows; this one is ours. */}
          <TextButton slot={null} onClick={() => choose(todayDate)} title="Go to today" className="mr-2">
            Today
          </TextButton>
          <Calendar.NavButton slot="previous" />
          <Calendar.NavButton slot="next" />
        </Calendar.Header>
        <Calendar.Grid>
          <Calendar.GridHeader>{(name) => <Calendar.HeaderCell>{name}</Calendar.HeaderCell>}</Calendar.GridHeader>
          <Calendar.GridBody>
            {(date) => (
              // Days after today are dimmed, not struck through: nothing's cancelled, they just haven't come.
              <Calendar.Cell date={date} className="data-[disabled=true]:no-underline">
                {({ formattedDate }) => (
                  <>
                    {formattedDate}
                    {byDay.has(date.toString()) && <Calendar.CellIndicator className="size-1 bg-brand" />}
                  </>
                )}
              </Calendar.Cell>
            )}
          </Calendar.GridBody>
        </Calendar.Grid>
      </Calendar>

      {/* The chosen day: beside the month, or under it where the grid is narrow. */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col border-t border-line pt-3 @lg:border-t-0 @lg:border-l @lg:pt-1 @lg:pl-5">
        <p className="mb-3 text-[12.5px] text-fg-2">
          <span className="font-medium text-fg">{dayName}</span>
          {entries.length > 0 && ` · ${plural(entries.length, "commit")} in ${plural(projects, "project")}`}
        </p>
        {error ? (
          <p role="alert" className="text-[12.5px] text-bad">
            Couldn&apos;t read your commits: {error}
          </p>
        ) : !log ? (
          <p className="text-[12.5px] text-fg-3">Reading your commits…</p>
        ) : entries.length === 0 ? (
          <p className="text-[12.5px] text-fg-3">
            Nothing committed.
            {lastWorked && lastWorked !== day.toString() && (
              <>
                {" "}
                Last work:{" "}
                <TextButton size="inherit" onClick={() => choose(parseDate(lastWorked))}>
                  {dayLabel(parseDate(lastWorked))}
                </TextButton>
              </>
            )}
          </p>
        ) : (
          // Keyed by day, so a new day starts at the top. Its project links make it reachable by keyboard.
          <div
            key={day.toString()}
            ref={feed}
            className={`min-h-0 flex-1 overflow-y-auto ${moreBelow ? "mask-b-from-[calc(100%-2rem)]" : ""}`}
          >
            <ol className="ml-2 border-l border-line">
              {entries.map((e) => (
                <li key={`${e.project}/${e.hash}`} className="relative pb-3 pl-4 last:pb-0">
                  <span aria-hidden className="absolute top-1.5 -left-1 size-2 rounded-full bg-brand ring-2 ring-surface" />
                  <p className="text-[12px] text-fg-3 tabular-nums">
                    <time dateTime={e.at}>{timeOf(e.at)}</time> ·{" "}
                    <TextButton size="inherit" onClick={() => ctx.actions.open(e.project)}>
                      {e.project}
                    </TextButton>
                  </p>
                  <p className="truncate text-[13px] text-fg" title={e.subject}>
                    {e.subject}
                  </p>
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>
      </div>
    </Tile>
  );
}
