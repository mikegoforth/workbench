"use client";

import { useEffect, useMemo, useState } from "react";
import { EthernetPort, LoaderCircle } from "lucide-react";
import type { ListeningPort, PortOwner, PortsResult } from "@/lib/types";
import { Chip, EmptyState, FilterBar, PageBody } from "./ui";
import PortsTree from "./PortsTree";
import type { Ctx } from "./model";
import { useRefresh } from "./useRefresh";

// Light enough to poll while the page is open (lsof + ps, or netstat + one PowerShell call).
const POLL_MS = 10_000;

type Group = "projects" | "containers" | "other";

const GROUPS: { id: Group; label: string }[] = [
  { id: "projects", label: "Projects" },
  { id: "containers", label: "Containers" },
  { id: "other", label: "Other processes" },
];

/** Which chip a row falls under: anything a project runs, any container, or the rest. */
function groupOf(owner: PortOwner): Group {
  if (owner.kind === "container") return "containers";
  if (owner.kind === "run" || (owner.kind === "process" && owner.project)) return "projects";
  return "other";
}

const ownerProject = (owner: PortOwner): string | null => (owner.kind === "self" ? null : owner.project);

/** Words a filter can match: port, addresses, process, pid, project, container, stack, service, image. */
function haystack(p: ListeningPort): string {
  const o = p.owner;
  const parts = [`:${p.port}`, String(p.port), ...p.addresses, p.process, p.pid?.toString(), ownerProject(o)];
  if (o.kind === "container") parts.push(o.container, o.stack, o.service, o.image);
  if (o.kind === "run") parts.push(o.script, o.task);
  if (o.kind === "self") parts.push("workbench");
  return parts.filter(Boolean).join(" ").toLowerCase();
}

async function fetchPorts(): Promise<PortsResult> {
  const res = await fetch("/api/ports");
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.error ?? `Request failed (${res.status})`);
  return body as PortsResult;
}

/**
 * The Ports page: every listening TCP port and what holds it, as a tree (what
 * holds each port, with branches to ports open to your network in amber),
 * under one filter row.
 */
export default function PortsView({ ctx }: { ctx: Ctx }) {
  const [result, setResult] = useState<PortsResult | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState("");
  const [groups, setGroups] = useState<Set<Group>>(new Set());
  const [networkOnly, setNetworkOnly] = useState(false);

  // Bumped by Refresh and after a Stop, to check again right away.
  const [check, setCheck] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const load = () => {
      fetchPorts()
        .then((r) => {
          if (cancelled) return;
          setResult(r);
          setFailed(null);
        })
        .catch((e: Error) => {
          if (!cancelled) setFailed(e.message);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    };
    load();
    const timer = setInterval(() => {
      if (!document.hidden) load();
    }, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [check]);

  const refresh = () => {
    setLoading(true);
    setCheck((n) => n + 1);
  };
  // The top bar's refresh lists them again.
  useRefresh(refresh);

  const all = useMemo(() => result?.ports ?? [], [result]);
  const q = query.trim().toLowerCase();
  const matching = useMemo(() => (q ? all.filter((p) => haystack(p).includes(q)) : all), [all, q]);
  const rows = matching.filter((p) => (groups.size === 0 || groups.has(groupOf(p.owner))) && (!networkOnly || p.scope === "network"));
  const exposed = all.filter((p) => p.scope === "network").length;
  const filtered = q !== "" || groups.size > 0 || networkOnly;

  const toggle = (g: Group) =>
    setGroups((prev) => {
      const next = new Set(prev);
      if (next.has(g)) next.delete(g);
      else next.add(g);
      return next;
    });

  const error = failed ?? result?.error;

  const loadingNote = (
    <>
      <LoaderCircle aria-hidden size={18} className="mr-2 inline animate-spin text-brand" />
      Checking which ports are open…
    </>
  );
  const empty =
    filtered && all.length > 0 ? (
      <EmptyState icon={EthernetPort} title="No ports match">
        Clear the filter to see all {all.length}.
      </EmptyState>
    ) : (
      <EmptyState icon={EthernetPort} title="Nothing is listening">
        No TCP ports are open on this computer right now. Start a project&apos;s dev environment and its port shows up here.
      </EmptyState>
    );
  const filterBar = (
    <FilterBar value={query} onChange={setQuery} placeholder="Filter by port, project, container or process" className="px-0! pt-0!">
      {GROUPS.map((g) => (
        <Chip key={g.id} active={groups.has(g.id)} onClick={() => toggle(g.id)} count={matching.filter((p) => groupOf(p.owner) === g.id).length}>
          {g.label}
        </Chip>
      ))}
      <Chip active={networkOnly} onClick={() => setNetworkOnly((v) => !v)} count={matching.filter((p) => p.scope === "network").length}>
        Open to network
      </Chip>
    </FilterBar>
  );
  const totals = (
    <span className="tabular-nums">
      {filtered && rows.length !== all.length ? `${rows.length} of ${all.length}` : all.length} listening
      {exposed > 0 && <span className="text-warn"> · {exposed} open to the network</span>}
    </span>
  );

  return (
    <>
      {/* No page header: the tree leads, as on the Dashboard. The heading stays for screen readers. */}
      <h1 className="sr-only">Ports</h1>
      <PageBody>
        <p className="mb-4 text-[13.5px] text-fg-2">Every TCP port listening on this computer and what holds it.</p>
        {/* No card: the tree sits on the page, like the Dashboard's, and its chips carry their own surface. */}
        {/* While the top bar's refresh lists them again, the tree stays, dimmed. */}
        <div aria-busy={loading} className={`flex flex-col gap-2 transition-opacity ${loading ? "opacity-60" : ""}`}>
          {filterBar}
          {error && (
            <p role="alert" className="rounded-lg border border-bad-line bg-bad-soft px-5 py-3 text-[13px] text-bad">
              Couldn&apos;t list every port: {error}
            </p>
          )}
          {!result && !failed ? (
            <p className="py-6 text-[13px] text-fg-2">{loadingNote}</p>
          ) : rows.length === 0 ? (
            empty
          ) : (
            <PortsTree ports={rows} onOpenProject={ctx.actions.open} />
          )}
          <p className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 pt-2 text-[12.5px] text-fg-2">
            <span className="text-fg-3">{result?.note}</span>
            {totals}
          </p>
        </div>
      </PageBody>
    </>
  );
}
