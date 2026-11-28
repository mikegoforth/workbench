"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ContainerLogLine, ContainerLogs, ContainersUsage, DevStatus } from "@/lib/types";
import { serviceState } from "../Docker";

/*
 * Data the Running page's Monitor, Inspector and Logs views share: every
 * running project's dev status, a rolling history of container CPU and memory
 * (kept while the page is open, so charts fill in over time), and live logs.
 */

const DEV_POLL_MS = 5000;
const USAGE_POLL_MS = 20_000;
const LOGS_POLL_MS = 3000;
/** 15 minutes of 20-second samples. */
export const HISTORY = 45;
const MAX_LOG_LINES = 400;

/** Each project's /api/dev status, refreshed every 5 s while the page is visible. */
export function useDevs(names: string[]): Record<string, DevStatus> {
  const [devs, setDevs] = useState<Record<string, DevStatus>>({});
  const key = names.join("\0");
  useEffect(() => {
    let cancelled = false;
    const list = key ? key.split("\0") : [];
    const load = () => {
      if (document.hidden) return;
      Promise.all(
        list.map((name) =>
          fetch(`/api/dev?project=${encodeURIComponent(name)}`)
            .then((res) => (res.ok ? (res.json() as Promise<DevStatus>) : null))
            .catch(() => null)
            .then((s) => [name, s] as const)
        )
      ).then((pairs) => {
        if (cancelled) return;
        setDevs(Object.fromEntries(pairs.filter(([, s]) => s !== null)) as Record<string, DevStatus>);
      });
    };
    load();
    const timer = setInterval(load, DEV_POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [key]);
  return devs;
}

export interface UsageSample {
  at: number;
  cpu: number | null;
  memory: number | null;
  memoryLimit: number | null;
}

/** Container CPU and memory, sampled every 20 s; up to 15 minutes kept per container id. */
export function useUsageHistory(enabled: boolean): { latest: ContainersUsage | null; history: Record<string, UsageSample[]> } {
  const [latest, setLatest] = useState<ContainersUsage | null>(null);
  const [history, setHistory] = useState<Record<string, UsageSample[]>>({});
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    const load = () => {
      if (document.hidden) return;
      fetch("/api/containers/usage")
        .then((res) => (res.ok ? (res.json() as Promise<ContainersUsage>) : null))
        .then((u) => {
          if (cancelled || !u) return;
          setLatest(u);
          const at = Date.parse(u.at);
          setHistory((prev) => {
            const next: Record<string, UsageSample[]> = {};
            for (const [id, use] of Object.entries(u.usage)) {
              next[id] = [...(prev[id] ?? []), { at, cpu: use.cpu, memory: use.memory, memoryLimit: use.memoryLimit }].slice(-HISTORY);
            }
            return next;
          });
        })
        .catch(() => {});
    };
    load();
    const timer = setInterval(load, USAGE_POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [enabled]);
  return { latest, history };
}

const lineKey = (l: ContainerLogLine) => `${l.ts}\0${l.container}\0${l.stream}\0${l.text}`;

/** Recent container output per project, appended every 3 s; `paused` stops fetching. */
export function useLogs(projects: string[], paused: boolean): Record<string, ContainerLogLine[]> {
  const [logs, setLogs] = useState<Record<string, ContainerLogLine[]>>({});
  const since = useRef<Record<string, string>>({});
  const key = projects.join("\0");
  useEffect(() => {
    if (paused) return;
    let cancelled = false;
    const list = key ? key.split("\0") : [];
    const load = () => {
      if (document.hidden) return;
      for (const project of list) {
        const from = since.current[project];
        fetch(`/api/docker/logs?project=${encodeURIComponent(project)}${from ? `&since=${encodeURIComponent(from)}` : ""}`)
          .then((res) => (res.ok ? (res.json() as Promise<ContainerLogs>) : null))
          .then((data) => {
            if (cancelled || !data) return;
            setLogs((prev) => {
              const old = prev[project] ?? [];
              const seen = new Set(old.map(lineKey));
              // --since includes its boundary second, so drop lines already shown.
              const fresh = from ? data.lines.filter((l) => l.ts >= from && !seen.has(lineKey(l))) : data.lines;
              const all = [...old, ...fresh].slice(-MAX_LOG_LINES);
              if (all.length) since.current[project] = all[all.length - 1].ts;
              return { ...prev, [project]: all };
            });
          })
          .catch(() => {});
      }
    };
    load();
    const timer = setInterval(load, LOGS_POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [key, paused]);
  return logs;
}

/** A copy of a record without one key. */
function without<T>(record: Record<string, T>, key: string): Record<string, T> {
  const next = { ...record };
  delete next[key];
  return next;
}

/** Stop a project (dev process and containers) or restart its running stacks, with a busy flag and error per project. */
export function useProjectActions(onActivity: () => void) {
  const [busy, setBusy] = useState<Record<string, "stop" | "restart">>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const post = async (url: string, body: object, fallback: string) => {
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? fallback);
  };
  const run = useCallback(
    async (name: string, kind: "stop" | "restart", dev: DevStatus | undefined) => {
      setBusy((b) => ({ ...b, [name]: kind }));
      setErrors((x) => without(x, name));
      try {
        if (kind === "stop") await post("/api/dev", { projectName: name, action: "stop" }, "Couldn't stop it");
        else {
          for (const stack of dev?.stacks ?? []) {
            if (stack.services.some((s) => serviceState(s).up)) {
              await post("/api/docker", { projectName: name, stack: stack.name, dir: stack.dir, action: "restart" }, `Couldn't restart ${stack.name}`);
            }
          }
        }
        onActivity();
      } catch (e) {
        setErrors((x) => ({ ...x, [name]: (e as Error).message }));
      } finally {
        setBusy((b) => without(b, name));
      }
    },
    [onActivity]
  );
  return { busy, errors, stop: (name: string, dev?: DevStatus) => run(name, "stop", dev), restart: (name: string, dev?: DevStatus) => run(name, "restart", dev) };
}

/**
 * Chart colors per project: the validated categorical order (dataviz palette),
 * assigned alphabetically so a project keeps its color; past eight, "Other".
 */
const SERIES = ["#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#e87ba4", "#008300", "#6250d6", "#e34948"];
export const OTHER_COLOR = "#8a8a86";
export function projectColors(names: string[]): Map<string, string> {
  return new Map([...names].sort((a, b) => a.localeCompare(b)).map((n, i) => [n, SERIES[i] ?? OTHER_COLOR]));
}
