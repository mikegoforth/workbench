"use client";

import { useEffect, useState } from "react";
import { Circle, CircleAlert, CircleCheck, Container, Globe, SquareTerminal, TriangleAlert, type LucideIcon } from "lucide-react";
import { ageShort } from "@/lib/format";
import { NODE_H, NODE_W } from "@/lib/stackLayout";
import type { Tone } from "@/lib/status";
import type { DevService, PortsResult } from "@/lib/types";
import { serviceState } from "../Docker";

/** Shared pieces of the Running page's views. */

const TONE_ICON: Record<Tone, { Icon: LucideIcon; className: string }> = {
  ok: { Icon: CircleCheck, className: "fill-ok-dot text-surface" },
  info: { Icon: CircleCheck, className: "fill-ok-dot text-surface" },
  warn: { Icon: TriangleAlert, className: "fill-warn-dot text-surface" },
  bad: { Icon: CircleAlert, className: "fill-bad-dot text-surface" },
  neutral: { Icon: Circle, className: "text-fg-3" },
};

/** A status glyph in the console's style; with `label`, screen readers hear it. */
export function ToneIcon({ tone, label, size = 14 }: { tone: Tone; label?: string; size?: number }) {
  const { Icon, className } = TONE_ICON[tone];
  return label ? (
    <Icon role="img" aria-label={label} size={size} strokeWidth={2} className={`shrink-0 ${className}`} />
  ) : (
    <Icon aria-hidden size={size} strokeWidth={2} className={`shrink-0 ${className}`} />
  );
}

/** Text color for a status word. */
export const TONE_TEXT: Record<Tone, string> = { ok: "text-ok", info: "text-ok", warn: "text-warn", bad: "text-bad", neutral: "text-fg-3" };

/** A host port, linked when it's a web page; amber with a globe when it's reachable beyond this computer. */
export function PortChip({ port, url, exposed = false }: { port: number; url?: string | null; exposed?: boolean }) {
  const look = exposed ? "bg-warn-soft text-fg" : url ? "bg-brand-soft text-brand-text hover:underline" : "bg-subtle text-fg";
  const body = (
    <>
      {exposed && <Globe aria-hidden size={11} strokeWidth={2.4} />}
      {port}
    </>
  );
  const className = `inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[12px] font-medium tabular-nums ${look}`;
  const title = exposed ? `${port} is reachable from your network, not just this computer` : undefined;
  return url ? (
    <a href={url} target="_blank" rel="noopener noreferrer" className={className} title={title} onClick={(e) => e.stopPropagation()}>
      {body}
    </a>
  ) : (
    <span className={className} title={title}>
      {body}
    </span>
  );
}

/** The outline of a node: a heavier ring in the status color when it needs a look. */
export function nodeRing(tone: Tone): string {
  if (tone === "bad") return "border-2 border-bad-dot bg-bad-soft";
  if (tone === "warn") return "border-2 border-warn-dot bg-surface";
  return "border border-line-strong bg-surface";
}

/** A process on this computer: the dev server Workbench started, or one started elsewhere. */
export function ProcessNode({ title, sub, port, url, tone = "ok", fixed = false }: { title: string; sub: string; port?: number | null; url?: string | null; tone?: Tone; fixed?: boolean }) {
  return (
    <div className={`flex items-center gap-2.5 rounded-xl px-3 ${nodeRing(tone)} ${fixed ? "" : "min-h-16"}`} style={fixed ? { width: NODE_W, height: NODE_H } : undefined}>
      <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand-soft text-brand-text">
        <SquareTerminal size={16} strokeWidth={2.2} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col py-2">
        <span className="truncate text-[14px] font-medium text-fg">{title}</span>
        <span className={`truncate text-[12px] ${TONE_TEXT[tone]}`}>{sub}</span>
      </span>
      {port ? <PortChip port={port} url={url} /> : null}
    </div>
  );
}

/** A compose service: name, state, uptime and the ports it publishes. Fixed size so the map can place it. */
export function ServiceNode({ service, urls }: { service: DevService; urls: Map<number, string | null> }) {
  const st = serviceState(service);
  const since = st.up && service.startedAt ? ` · ${ageShort(service.startedAt)}` : "";
  const faded = service.state === "not created";
  return (
    <div
      className={`flex items-center gap-2.5 rounded-xl px-3 ${nodeRing(st.tone)} ${faded ? "opacity-60" : ""}`}
      style={{ width: NODE_W, height: NODE_H }}
      title={service.image ?? undefined}
    >
      <span aria-hidden className={`grid size-8 shrink-0 place-items-center rounded-lg ${st.tone === "bad" ? "bg-surface text-bad" : "bg-subtle text-fg-2"}`}>
        <Container size={16} strokeWidth={2.2} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-[14px] font-medium text-fg">{service.name}</span>
        <span className={`inline-flex min-w-0 items-center gap-1 text-[12px] ${TONE_TEXT[st.tone]}`}>
          <ToneIcon tone={st.tone} size={12} />
          <span className="truncate">
            {st.label}
            {since}
          </span>
        </span>
      </span>
      {service.ports.length > 0 && (
        <span className="flex shrink-0 gap-1">
          {service.ports.slice(0, 2).map((port) => (
            <PortChip key={port} port={port} url={urls.get(port)} exposed={service.exposedPorts.includes(port)} />
          ))}
          {service.ports.length > 2 && <span className="self-center text-[11px] text-fg-3">+{service.ports.length - 2}</span>}
        </span>
      )}
    </div>
  );
}

const PORTS_POLL_MS = 10_000;

/** Every listening port on this computer, refreshed every 10 s while the page is visible. */
export function usePorts(): PortsResult | null {
  const [ports, setPorts] = useState<PortsResult | null>(null);
  useEffect(() => {
    let cancelled = false;
    const load = () => {
      if (document.hidden) return;
      fetch("/api/ports")
        .then((res) => (res.ok ? (res.json() as Promise<PortsResult>) : null))
        .then((r) => {
          if (!cancelled && r) setPorts(r);
        })
        .catch(() => {});
    };
    load();
    const timer = setInterval(load, PORTS_POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);
  return ports;
}

/** Port → its web URL (or null), from the ports listing. */
export const portUrls = (ports: PortsResult | null): Map<number, string | null> => new Map((ports?.ports ?? []).map((p) => [p.port, p.url]));

/** The command Start runs for the dev server, e.g. "npm run dev"; null if it only runs compose. */
export const devCommand = (steps: string[]): string | null => steps.find((s) => !s.startsWith("docker ")) ?? null;

/** The port in a dev server URL, e.g. 3000 from http://localhost:3000/. */
export function urlPort(url: string | null): number | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.port ? Number(u.port) : null;
  } catch {
    return null;
  }
}
