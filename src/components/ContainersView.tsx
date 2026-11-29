"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Check, ChevronDown, ChevronRight, Container, Copy, Hash, Layers, LoaderCircle, PackageOpen, Play, RotateCw, ScrollText, Square, Trash2 } from "lucide-react";
import { ageShort, formatBytes, plural, timeAgo } from "@/lib/format";
import type { Tone } from "@/lib/status";
import type { ContainerGroup, ContainerRow, ContainersList, ContainersUsage, ContainerStackGroup } from "@/lib/types";
import { DockerNotice, serviceState } from "./Docker";
import { Badge, Button, Card, EmptyState, PageBody, StatusDot, TextButton } from "./ui";
import type { Ctx } from "./model";
import { useRefresh } from "./useRefresh";
import { copyText, openContextMenu } from "./contextMenu";

const POLL_MS = 5000;
// `docker stats` takes a second or two and some CPU of its own: sample it less often.
const USAGE_POLL_MS = 20_000;

const isUp = (r: ContainerRow) => r.state === "running" || r.state === "restarting" || r.state === "paused";
/** Worth a logs button: it's up, or it failed. Not one that exited normally months ago. */
const hasUsefulLogs = (r: ContainerRow) => isUp(r) || !!r.problem;

async function getJSON<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.error ?? `Request failed (${res.status})`);
  return body as T;
}

const post = (body: object) =>
  getJSON<ContainersList>("/api/containers", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

/** Label and tone for a container: red exactly when Alerts would flag it. */
function rowState(r: ContainerRow): { label: string; tone: Tone; when: string | null } {
  const st = serviceState(r);
  const tone: Tone = r.problem ? "bad" : st.up ? st.tone : "neutral";
  const when = st.up ? null : r.finishedAt ? timeAgo(r.finishedAt) : r.state === "created" ? "never started" : null;
  return { label: st.label, tone, when };
}

const stackKey = (project: string | null, s: ContainerStackGroup) => `${project ?? ""}\0${s.name ?? ""}\0${s.dir ?? ""}`;

/** `docker logs <id>` to the clipboard, for containers workbench has no logs tab for. */
function CopyLogsCommand({ id }: { id: string }) {
  const [copied, setCopied] = useState(false);
  const command = `docker logs ${id.slice(0, 12)}`;
  return (
    <Button
      size="sm"
      variant="plain"
      icon={copied ? Check : Copy}
      aria-label={`Copy ${command}`}
      title={copied ? "Copied" : `Copy \`${command}\``}
      onClick={() => {
        navigator.clipboard
          ?.writeText(command)
          .then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          })
          .catch(() => {});
      }}
    />
  );
}

/**
 * Every Docker container on this computer, as compose stacks split by state:
 * stacks with a problem first (cards with a red edge), then running stacks as
 * cards (a line per container with its health, ports and CPU and memory, and
 * Start/Stop/Restart in the card's header), then stopped stacks as one
 * compact list (open one to see its containers), then containers outside any project, which can be stopped or
 * removed one at a time after confirming.
 */
export default function ContainersView({ ctx }: { ctx: Ctx }) {
  const [data, setData] = useState<ContainersList | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [usage, setUsage] = useState<ContainersUsage | null>(null);
  const [usageLoading, setUsageLoading] = useState(false);
  // `${key}:${action}` while a stack or container action runs.
  const [pending, setPending] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  // A container outside any project waiting for "are you sure".
  const [confirm, setConfirm] = useState<{ id: string; action: "stop" | "remove" } | null>(null);
  const [reload, setReload] = useState(0);
  // Stopped stacks opened by hand (they start folded).
  const [opened, setOpened] = useState<Set<string>>(new Set());
  const [, setTick] = useState(0);
  const usageBusy = useRef(false);

  useEffect(() => {
    let cancelled = false;
    const load = () => {
      if (document.hidden) return;
      getJSON<ContainersList>("/api/containers")
        .then((d) => {
          if (cancelled) return;
          setData(d);
          setLoadError(null);
        })
        .catch((e: Error) => {
          if (!cancelled) setLoadError(e.message);
        });
    };
    load();
    const timer = setInterval(load, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [reload]);

  const daemonUp = data?.docker.state === "running";

  const loadUsage = () => {
    if (usageBusy.current) return;
    usageBusy.current = true;
    setUsageLoading(true);
    getJSON<ContainersUsage>("/api/containers/usage")
      .then(setUsage)
      .catch((e: Error) => setUsage({ at: new Date().toISOString(), usage: {}, error: e.message }))
      .finally(() => {
        usageBusy.current = false;
        setUsageLoading(false);
      });
  };

  // CPU and memory: once the daemon answers, then on a slow timer while the page is visible.
  useEffect(() => {
    if (!daemonUp) return;
    loadUsage();
    const timer = setInterval(() => {
      if (!document.hidden) loadUsage();
    }, USAGE_POLL_MS);
    return () => clearInterval(timer);
  }, [daemonUp]);

  // Keep "as of 12s ago" honest between samples.
  useEffect(() => {
    const timer = setInterval(() => setTick((n) => n + 1), 5000);
    return () => clearInterval(timer);
  }, []);

  // The top bar's refresh: the list now, and CPU and memory.
  useRefresh(() => {
    setReload((n) => n + 1);
    if (daemonUp) loadUsage();
  });

  const run = async (key: string, action: string, body: object) => {
    setPending(`${key}:${action}`);
    setErrors((prev) => Object.fromEntries(Object.entries(prev).filter(([k]) => k !== key)));
    try {
      setData(await post(body));
      setConfirm(null);
      ctx.actions.activity();
      loadUsage();
    } catch (e) {
      setErrors((prev) => ({ ...prev, [key]: (e as Error).message }));
    } finally {
      setPending(null);
    }
  };

  const groups = useMemo(() => data?.groups ?? [], [data]);
  const all = useMemo(() => groups.flatMap((g) => g.stacks.flatMap((s) => s.containers.map((r) => ({ g, r })))), [groups]);
  const counts = { running: all.filter(({ r }) => isUp(r)).length, stopped: all.filter(({ r }) => !isUp(r)).length };
  const memoryInUse = all.reduce((n, { r }) => n + (isUp(r) ? (usage?.usage[r.id]?.memory ?? 0) : 0), 0);

  // Every stack, in the server's order (problems first, then running, then by name).
  const stacks: StackView[] = groups.flatMap((g) => g.stacks.map((s) => ({ g, s, key: stackKey(g.project, s), rows: s.containers }))).filter((v) => v.rows.length > 0);
  const inProject = stacks.filter((v) => v.g.project !== null);
  const needsLook = inProject.filter((v) => v.s.containers.some((r) => r.problem));
  const running = inProject.filter((v) => !needsLook.includes(v) && v.s.containers.some(isUp));
  const stopped = inProject.filter((v) => !needsLook.includes(v) && !v.s.containers.some(isUp));
  const others = stacks.filter((v) => v.g.project === null);
  const hiddenNames = new Set(ctx.items.filter((i) => i.project.hidden).map((i) => i.project.name));

  const stackActions = (g: ContainerGroup, s: ContainerStackGroup) => {
    if (g.project === null || s.name === null || s.dir === null) return null;
    const key = stackKey(g.project, s);
    const busy = pending?.startsWith(`${key}:`) ?? false;
    const isPending = (a: string) => pending === `${key}:${a}`;
    const act = (action: "start" | "stop" | "restart") => run(key, action, { project: g.project, stack: s.name, dir: s.dir, action });
    const up = s.containers.some(isUp);
    return up ? (
      <>
        <Button size="sm" icon={isPending("restart") ? LoaderCircle : RotateCw} spin={isPending("restart")} disabled={busy || !daemonUp} onClick={() => act("restart")}>
          Restart
        </Button>
        <Button size="sm" variant="danger" icon={isPending("stop") ? LoaderCircle : Square} spin={isPending("stop")} disabled={busy || !daemonUp} onClick={() => act("stop")}>
          Stop
        </Button>
      </>
    ) : (
      <Button size="sm" icon={isPending("start") ? LoaderCircle : Play} spin={isPending("start")} disabled={busy || !daemonUp} onClick={() => act("start")} title="docker compose up -d, or docker start if its compose files are gone">
        Start
      </Button>
    );
  };

  const rowActions = (g: ContainerGroup, r: ContainerRow) => {
    if (g.project !== null) {
      const project = g.project;
      return hasUsefulLogs(r) ? (
        <Button size="sm" variant="plain" icon={ScrollText} aria-label={`Logs for ${r.name}`} title={`${project}'s container logs`} onClick={() => ctx.actions.openTab(project, "logs")} />
      ) : null;
    }
    const busy = pending?.startsWith(`${r.id}:`) ?? false;
    const action = isUp(r) ? "stop" : "remove";
    return (
      <span className="inline-flex items-center gap-0.5">
        {hasUsefulLogs(r) && <CopyLogsCommand id={r.id} />}
        <Button
          size="sm"
          variant="danger"
          icon={busy ? LoaderCircle : action === "stop" ? Square : Trash2}
          spin={busy}
          disabled={busy || !daemonUp || confirm?.id === r.id}
          onClick={() => setConfirm({ id: r.id, action })}
          aria-label={`${action === "stop" ? "Stop" : "Remove"} ${r.name}`}
          title={action === "stop" ? "docker stop, after you confirm" : "docker rm, after you confirm (volumes are kept)"}
        >
          <span className="hidden sm:inline">{action === "stop" ? "Stop" : "Remove"}</span>
        </Button>
      </span>
    );
  };

  /** Stop or remove a container outside any project: asked in place, under its line. */
  const confirmLine = (r: ContainerRow) => {
    if (confirm?.id !== r.id) return null;
    const busy = pending === `${r.id}:${confirm.action}`;
    const stop = confirm.action === "stop";
    return (
      <div role="alertdialog" aria-label={`${stop ? "Stop" : "Remove"} ${r.name}?`} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-warn-line bg-warn-soft px-5 py-3 text-[13px]">
        <p className="min-w-0 flex-1 text-fg">
          <span className="font-medium">
            {stop ? "Stop" : "Remove"} <span className="font-mono">{r.name}</span>?
          </span>{" "}
          <span className="text-fg-2">
            It isn&apos;t part of any project in your project folders, so it may not be yours.{" "}
            {stop ? "docker stop sends it SIGTERM; it can be started again later." : "docker rm deletes the container; its volumes and image are kept."}
          </span>
        </p>
        <span className="flex gap-1">
          <Button size="sm" variant="plain" disabled={busy} onClick={() => setConfirm(null)}>
            Cancel
          </Button>
          <Button size="sm" variant="danger" icon={busy ? LoaderCircle : stop ? Square : Trash2} spin={busy} disabled={busy} onClick={() => run(r.id, confirm.action, { id: r.id, action: confirm.action })} autoFocus>
            {stop ? "Stop container" : "Remove container"}
          </Button>
        </span>
      </div>
    );
  };

  /** project › stack, the stack's folder, and "hidden" for a hidden project. */
  const stackTitle = (g: ContainerGroup, s: ContainerStackGroup) => (
    <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
      {g.project !== null && (
        <>
          <TextButton size="inherit" onClick={() => ctx.actions.open(g.project!)} className="text-[14px] font-medium" title={`Open ${g.project}`}>
            {g.project}
          </TextButton>
          {s.name !== null && s.name !== g.project && (
            <>
              <ChevronRight aria-hidden size={14} className="text-fg-3" />
              <span className="font-mono text-[13px] text-fg" title="Compose project">
                {s.name}
              </span>
            </>
          )}
          {hiddenNames.has(g.project) && <span className="text-[12px] text-fg-3">hidden</span>}
        </>
      )}
      {g.project === null && (s.name !== null ? <span className="font-mono text-[13px] text-fg">{s.name}</span> : <span className="text-[13px] text-fg-2">Not from a compose file</span>)}
      {s.dir && <span className="min-w-0 font-mono text-[12px] break-all text-fg-3">{g.project !== null ? `${s.dir}/` : s.dir}</span>}
    </span>
  );

  const stackError = (key: string) =>
    errors[key] && (
      <p role="alert" className="mt-1.5 text-[12.5px] font-medium wrap-break-word text-bad">
        {errors[key]}
      </p>
    );

  /** A stopped stack's note: how many containers, and when the last one stopped. */
  const stoppedNote = (s: ContainerStackGroup) => {
    const last = s.containers.map((r) => r.finishedAt).filter((t): t is string => !!t).sort().at(-1);
    return `${plural(s.containers.length, "container")} · ${last ? `stopped ${timeAgo(last)}` : "never started"}`;
  };

  /** One container: name and image, state, ports, CPU and memory, actions. */
  const containerLine = (g: ContainerGroup, r: ContainerRow, withUsage: boolean) => {
    const st = rowState(r);
    const use = usage?.usage[r.id];
    const up = isUp(r);
    const measuring = up && !use && (!usage || usageLoading);
    return (
      <li key={r.id}>
        <div
          className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 px-5 py-3 transition-colors hover:bg-hover lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,0.9fr)_minmax(0,1.6fr)_auto]"
          onContextMenu={(e) =>
            openContextMenu(e, `Actions for ${r.name}`, [
              { label: "Copy Container Name", icon: Copy, onSelect: () => copyText(r.name) },
              { label: "Copy Container ID", icon: Hash, onSelect: () => copyText(r.id) },
              { label: "Copy Image", icon: Layers, onSelect: () => copyText(r.image) },
            ])
          }
        >
          <span className="flex min-w-0 items-center gap-3">
            <StatusDot tone={st.tone} pulse={st.tone === "ok"} />
            <span className="min-w-0">
              <span className="block truncate font-mono text-[13px] font-medium text-fg" title={r.name}>
                {r.service ?? r.name}
              </span>
              <span className="block truncate font-mono text-[11.5px] text-fg-3" title={r.image}>
                {r.service && r.service !== r.name ? `${r.name} · ` : ""}
                {r.image}
              </span>
            </span>
          </span>
          <span className="col-start-2 row-start-1 flex flex-wrap items-center justify-end gap-x-2 gap-y-1 lg:col-start-auto lg:row-start-auto lg:justify-start">
            <Badge tone={st.tone} dot={false}>
              {st.label}
            </Badge>
            <span className="text-[12px] whitespace-nowrap text-fg-3 tabular-nums">{up ? (r.startedAt ? `up ${ageShort(r.startedAt)}` : "") : (st.when ?? "")}</span>
          </span>
          <span className="col-span-2 lg:col-span-1">
            <PortChips ports={r.ports} />
          </span>
          <span className="col-span-2 grid grid-cols-2 gap-4 lg:col-span-1">
            {withUsage && up ? (
              <>
                <Meter label="CPU" value={use?.cpu ?? null} max={100} text={use?.cpu != null ? `${use.cpu.toFixed(1)}%` : measuring ? "…" : "–"} />
                <Meter
                  label="Memory"
                  value={use?.memory ?? null}
                  max={use?.memoryLimit ?? null}
                  text={use?.memory != null ? formatBytes(use.memory) : measuring ? "…" : "–"}
                  title={use?.memoryLimit ? `${formatBytes(use.memory ?? 0)} of ${formatBytes(use.memoryLimit)}` : undefined}
                />
              </>
            ) : null}
          </span>
          <span className="col-start-2 row-start-1 flex justify-end lg:col-start-auto lg:row-start-auto">
            {rowActions(g, r)}
          </span>
        </div>
        {errors[r.id] && (
          <p role="alert" className="px-5 pb-2 text-[12px] font-medium text-bad">
            {errors[r.id]}
          </p>
        )}
        {confirmLine(r)}
      </li>
    );
  };

  /** A stack that's running (or needs a look) as a card: its title and actions, then a line per container. */
  const stackCard = ({ g, s, key, rows }: StackView, alert: boolean) => {
    const up = s.containers.filter(isUp).length;
    const problems = s.containers.filter((r) => r.problem).length;
    return (
      <Card key={key} className={alert ? "border-bad-line shadow-[inset_3px_0_0_var(--color-bad)]" : ""}>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line px-5 py-3">
          <Container aria-hidden size={16} strokeWidth={2} className="shrink-0 text-fg-3" />
          <div className="min-w-0 flex-1">
            {stackTitle(g, s)}
            {stackError(key)}
          </div>
          <span className="text-[12.5px] text-fg-2 tabular-nums">{up === 0 ? stoppedNote(s) : `${up} of ${s.containers.length} up`}</span>
          {problems > 0 && (
            <Badge tone="bad" dot>
              {plural(problems, "problem")}
            </Badge>
          )}
          <span className="flex gap-1">{stackActions(g, s)}</span>
        </div>
        <ul className="divide-y divide-line">{rows.map((r) => containerLine(g, r, true))}</ul>
      </Card>
    );
  };

  const toggleOpen = (key: string) =>
    setOpened((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const section = (title: string, count: string, aside?: ReactNode) => (
    <div className="mb-2.5 flex flex-wrap items-baseline gap-x-3 gap-y-1">
      <h2 className="text-[15px] font-medium text-fg">{title}</h2>
      <span className="text-[13px] text-fg-3 tabular-nums">{count}</span>
      {aside && <span className="ml-auto flex items-center gap-2 text-[12.5px] text-fg-3">{aside}</span>}
    </div>
  );

  let notice: ReactNode = null;
  if (!data) notice = <p className={`px-5 py-4 text-[13px] ${loadError ? "font-medium text-bad" : "text-fg-3"}`}>{loadError ?? "Reading containers…"}</p>;
  else if (!daemonUp)
    notice = (
      <div className="p-4">
        <DockerNotice docker={data.docker} starting={ctx.dockerStarting} onStart={ctx.actions.startDocker} inline />
      </div>
    );
  else if (all.length === 0)
    notice = (
      <EmptyState icon={Container} title="No containers">
        Docker is running, but has no containers, running or stopped.
      </EmptyState>
    );

  return (
    <>
      {/* No page header: the stacks lead. The heading stays for screen readers; the totals open the page. */}
      <h1 className="sr-only">Containers</h1>
      <PageBody>
        {notice && <Card>{notice}</Card>}
        {!notice && (
          <p className="mb-5 text-[12.5px] text-fg-2 tabular-nums">
            {counts.running} running · {counts.stopped} stopped{memoryInUse > 0 ? ` · ${formatBytes(memoryInUse)} in use` : ""}
          </p>
        )}

        {!notice && (
          <div className="space-y-8">
            {needsLook.length > 0 && (
              <section aria-label="Needs a look">
                {section("Needs a look", plural(needsLook.length, "stack"))}
                <div className="space-y-4">{needsLook.map((v) => stackCard(v, true))}</div>
              </section>
            )}

            {running.length > 0 && (
              <section aria-label="Running">
                {section(
                  "Running",
                  plural(running.length, "stack"),
                  <>
                    {usageLoading && <LoaderCircle aria-hidden size={13} className="animate-spin" />}
                    <span className={usage?.error ? "text-bad" : undefined}>
                      {usage?.error ? `CPU and memory unavailable: ${usage.error}` : usage ? `CPU and memory as of ${timeAgo(usage.at)}, every 20 seconds` : "Measuring CPU and memory…"}
                    </span>
                  </>
                )}
                <div className="space-y-4">{running.map((v) => stackCard(v, false))}</div>
              </section>
            )}

            {stopped.length > 0 && (
              <section aria-label="Stopped">
                {section("Stopped", plural(stopped.length, "stack"))}
                <Card>
                  <ul className="divide-y divide-line">
                    {stopped.map(({ g, s, key, rows }) => {
                      const open = opened.has(key);
                      return (
                        <li key={key}>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2 sm:px-4">
                            <Button size="sm" variant="plain" icon={open ? ChevronDown : ChevronRight} aria-expanded={open} aria-label={`${open ? "Hide" : "Show"} ${s.name ?? g.project}'s containers`} onClick={() => toggleOpen(key)} />
                            <div className="min-w-0 flex-1">
                              {stackTitle(g, s)}
                              {stackError(key)}
                            </div>
                            <span className="text-[12.5px] text-fg-3 tabular-nums">{stoppedNote(s)}</span>
                            <span className="flex gap-1">{stackActions(g, s)}</span>
                          </div>
                          {open && <ul className="divide-y divide-line border-t border-line bg-bg/40">{rows.map((r) => containerLine(g, r, false))}</ul>}
                        </li>
                      );
                    })}
                  </ul>
                </Card>
              </section>
            )}

            {others.length > 0 && (
              <section aria-label="Other containers">
                {section("Other containers", plural(others.reduce((n, v) => n + v.rows.length, 0), "container"), <span>not in any project; often forgotten leftovers</span>)}
                <Card>
                  {others.map(({ g, s, key, rows }) => (
                    <div key={key} className="border-b border-line last:border-b-0">
                      <div className="flex items-center gap-2 border-b border-line bg-subtle px-5 py-2">
                        <PackageOpen aria-hidden size={15} strokeWidth={2} className="shrink-0 text-fg-3" />
                        {stackTitle(g, s)}
                      </div>
                      <ul className="divide-y divide-line">{rows.map((r) => containerLine(g, r, true))}</ul>
                    </div>
                  ))}
                </Card>
              </section>
            )}

          </div>
        )}
      </PageBody>
    </>
  );
}

interface StackView {
  g: ContainerGroup;
  s: ContainerStackGroup;
  key: string;
  /** Its containers. */
  rows: ContainerRow[];
}

/** Published ports as chips that open localhost:port. */
function PortChips({ ports }: { ports: number[] }) {
  if (ports.length === 0) return null;
  return (
    <span className="flex flex-wrap gap-1.5">
      {ports.map((port) => (
        <a
          key={port}
          href={`http://localhost:${port}`}
          target="_blank"
          rel="noopener noreferrer"
          title={`Open localhost:${port}`}
          className="rounded-full border border-line px-2 py-0.5 font-mono text-[12px] text-brand-text transition-colors hover:border-brand hover:bg-brand-soft"
        >
          :{port}
        </a>
      ))}
    </span>
  );
}

/** A label, a figure, and a thin bar of how much of the limit it is (none when there's no limit to measure against). */
function Meter({ label, value, max, text, title }: { label: string; value: number | null; max: number | null; text: string; title?: string }) {
  const share = value != null && max ? Math.min(1, value / max) : null;
  return (
    <span className="min-w-0" title={title}>
      <span className="flex items-baseline justify-between gap-2 text-[12px]">
        <span className="text-fg-3">{label}</span>
        <span className="text-fg-2 tabular-nums">{text}</span>
      </span>
      <span aria-hidden className="mt-1 block h-1 overflow-hidden rounded-full bg-line">
        {share !== null && <span className="block h-full rounded-full" style={{ width: `${Math.max(2, share * 100)}%`, background: "var(--chart-1)" }} />}
      </span>
    </span>
  );
}
