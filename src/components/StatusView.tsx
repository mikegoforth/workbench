"use client";

import { useEffect, useRef, useState } from "react";
import { ExternalLink, LoaderCircle, Play, RefreshCw, Settings } from "lucide-react";
import { olderThan, timeAgo } from "@/lib/format";
import type { StatusCheck, StatusState, SystemStatus } from "@/lib/types";
import { Button, Card, LinkButton, PageBody } from "./ui";
import type { Ctx } from "./model";
import { copyText } from "./contextMenu";
import { useRefresh } from "./useRefresh";

/** How often the page checks again while it's open (and the window is visible). */
const POLL_MS = 60_000;
/** CI and review data older than this is amber. */
const GITHUB_STALE_MS = 15 * 60_000;

const GROUPS: { id: StatusCheck["group"]; title: string }[] = [
  { id: "connectivity", title: "Connectivity" },
  { id: "computer", title: "This computer" },
  { id: "workbench", title: "Workbench" },
];
const WORD: Record<StatusState, string> = { ok: "Working", warn: "Needs a look", bad: "Not working", off: "Not set up" };
const INK: Record<StatusState, string> = { ok: "text-ok", warn: "text-warn", bad: "text-bad", off: "text-fg-3" };

/** A status light: a dot in its color with a soft glow; a failing one pulses. */
function Light({ state, big = false }: { state: StatusState; big?: boolean }) {
  return (
    <span role="img" aria-label={WORD[state]} className={`relative inline-grid shrink-0 place-items-center ${big ? "size-5" : "size-3"} ${INK[state]}`}>
      {state === "bad" && <span className="absolute inset-0 rounded-full bg-current opacity-40 motion-safe:animate-ping" />}
      <span
        className={`rounded-full bg-current ${big ? "size-3.5 shadow-[0_0_0_5px_color-mix(in_oklab,currentColor_20%,transparent)]" : "size-2.5 shadow-[0_0_0_3px_color-mix(in_oklab,currentColor_20%,transparent)]"} ${state === "off" ? "opacity-50" : ""}`}
      />
    </span>
  );
}

/** The checks the page can answer itself: the last scan, and how fresh GitHub's CI and review data is. */
function localChecks(ctx: Ctx): StatusCheck[] {
  const scan: StatusCheck = ctx.scanning
    ? { id: "scan", group: "workbench", name: "Project scan", state: "ok", summary: "Scanning now…" }
    : ctx.scannedAt
      ? { id: "scan", group: "workbench", name: "Project scan", state: "ok", summary: `Last scanned ${timeAgo(ctx.scannedAt)}` }
      : { id: "scan", group: "workbench", name: "Project scan", state: "off", summary: "Not scanned yet" };
  const o = ctx.overview;
  const github: StatusCheck = !o
    ? { id: "github-data", group: "workbench", name: "CI and review data", state: "off", summary: "Asking GitHub…" }
    : o.githubError
      ? { id: "github-data", group: "workbench", name: "CI and review data", state: "bad", summary: "Couldn't get them from GitHub", detail: o.githubError }
      : olderThan(o.generatedAt, GITHUB_STALE_MS)
        ? { id: "github-data", group: "workbench", name: "CI and review data", state: "warn", summary: `As of ${timeAgo(o.generatedAt)}`, detail: "Refresh in the top bar asks GitHub again." }
        : { id: "github-data", group: "workbench", name: "CI and review data", state: "ok", summary: `As of ${timeAgo(o.generatedAt)}` };
  return [scan, github];
}

/** A check's fix: a link, a command to copy, Start Docker, or a page. */
function Fix({ fix, ctx }: { fix: NonNullable<StatusCheck["fix"]>; ctx: Ctx }) {
  const [copied, setCopied] = useState(false);
  switch (fix.kind) {
    case "link":
      return (
        <LinkButton size="sm" variant="ghost" icon={ExternalLink} href={fix.url}>
          {fix.label}
        </LinkButton>
      );
    case "command":
      return (
        <Button
          size="sm"
          variant="ghost"
          title="Copy, then run it in a terminal"
          onClick={() => {
            copyText(fix.command);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
        >
          <code className="font-mono text-[12px]">{copied ? "Copied" : fix.command}</code>
        </Button>
      );
    case "start-docker":
      return (
        <Button size="sm" variant="ghost" icon={ctx.dockerStarting ? LoaderCircle : Play} spin={ctx.dockerStarting} disabled={ctx.dockerStarting} onClick={ctx.actions.startDocker}>
          {ctx.dockerStarting ? "Starting" : "Start Docker"}
        </Button>
      );
    case "page":
      return (
        <Button size="sm" variant="ghost" icon={Settings} onClick={() => ctx.actions.go(fix.view)}>
          {fix.label}
        </Button>
      );
  }
}

function CheckRow({ check, ctx }: { check: StatusCheck; ctx: Ctx }) {
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-5 py-3">
      <Light state={check.state} />
      <div className="min-w-0 flex-1">
        <p className="text-[13.5px]">
          <span className="font-medium text-fg">{check.name}</span>
          <span className={`ml-2 ${check.state === "ok" || check.state === "off" ? "text-fg-2" : INK[check.state]}`}>{check.summary}</span>
        </p>
        {(check.detail || check.resetsAt) && (
          <p className="mt-0.5 text-[12.5px] wrap-break-word text-fg-3">
            {check.detail}
            {check.resetsAt && ` · resets at ${new Date(check.resetsAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`}
          </p>
        )}
      </div>
      {check.ms !== undefined && (
        <span className="shrink-0 text-[12px] text-fg-3 tabular-nums" title="How long it took to answer">
          {check.ms < 1000 ? `${check.ms} ms` : `${(check.ms / 1000).toFixed(1)} s`}
        </span>
      )}
      {check.fix && <Fix fix={check.fix} ctx={ctx} />}
    </li>
  );
}

/**
 * Status (under Utilities): whether everything Workbench depends on is
 * working, each with a status light. Connectivity: GitHub's own status and
 * your access through gh (with what's left of the rate limit). This computer:
 * Docker and Git. Workbench: the project folders, its data folder, the last
 * scan and how fresh the CI and review data is. One line on top sums it up.
 * Checks every minute while open; the top bar's refresh checks at once.
 */
export default function StatusView({ ctx }: { ctx: Ctx }) {
  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(true);
  const [check, setCheck] = useState(0);
  const first = useRef(true);

  useEffect(() => {
    let live = true;
    const load = (fresh: boolean) => {
      setChecking(true);
      fetch(`/api/system-status${fresh ? "?fresh=1" : ""}`)
        .then(async (res) => {
          const body = await res.json().catch(() => null);
          if (!res.ok) throw new Error(body?.error ?? `Request failed (${res.status})`);
          return body as SystemStatus;
        })
        .then((s) => {
          if (!live) return;
          setStatus(s);
          setError(null);
        })
        .catch((e: Error) => live && setError(e.message))
        .finally(() => live && setChecking(false));
    };
    load(!first.current);
    first.current = false;
    const timer = setInterval(() => {
      if (!document.hidden) load(true);
    }, POLL_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [check]);
  const again = () => setCheck((n) => n + 1);
  useRefresh(again);

  const checks = [...(status?.checks ?? []), ...localChecks(ctx)];
  const bad = checks.filter((c) => c.state === "bad").length;
  const warn = checks.filter((c) => c.state === "warn").length;
  const overall: StatusState = !status ? "off" : bad > 0 ? "bad" : warn > 0 ? "warn" : "ok";
  const headline = !status
    ? error
      ? "Couldn't run the checks"
      : "Checking…"
    : bad > 0
      ? `${bad} ${bad === 1 ? "thing isn't" : "things aren't"} working${warn ? `, ${warn} to look at` : ""}`
      : warn > 0
        ? `${warn} ${warn === 1 ? "thing needs" : "things need"} a look`
        : "Everything is working";

  return (
    <>
      {/* No page header, like the other pages: the overall light leads. */}
      <h1 className="sr-only">Status</h1>
      <PageBody>
        <div className="max-w-4xl space-y-8">
          <Card aria-live="polite" className={`flex flex-wrap items-center gap-x-4 gap-y-3 px-5 py-4 ${overall === "bad" ? "border-bad-line shadow-[inset_3px_0_0_var(--color-bad)]" : ""}`}>
            {!status && !error ? <LoaderCircle aria-hidden size={20} className="shrink-0 animate-spin text-fg-3" /> : <Light state={error && !status ? "bad" : overall} big />}
            <div className="min-w-0 flex-1">
              <p className="text-[16px] font-medium text-fg">{headline}</p>
              <p className="mt-0.5 text-[12.5px] text-fg-3">
                {error && status ? `Couldn't check again: ${error}. ` : error ? `${error}. ` : ""}
                {status ? `Checked ${timeAgo(status.checkedAt)} · every minute while this page is open` : "Asking GitHub, Docker and Git…"}
              </p>
            </div>
            <Button size="sm" variant="ghost" icon={checking ? LoaderCircle : RefreshCw} spin={checking} disabled={checking} onClick={again}>
              {checking ? "Checking" : "Check again"}
            </Button>
          </Card>

          {GROUPS.map((g) => {
            const rows = checks.filter((c) => c.group === g.id);
            if (rows.length === 0) return null;
            return (
              <section key={g.id} aria-labelledby={`status-${g.id}`}>
                <h2 id={`status-${g.id}`} className="mb-2.5 text-[15px] font-medium text-fg">
                  {g.title}
                </h2>
                <Card>
                  <ul className="divide-y divide-line">
                    {rows.map((c) => (
                      <CheckRow key={c.id} check={c} ctx={ctx} />
                    ))}
                  </ul>
                </Card>
              </section>
            );
          })}
        </div>
      </PageBody>
    </>
  );
}
