"use client";

// One project's dev status, polled, with its Stop and Restart actions; used by
// the Dashboard and the Running page's Map and Cards views.

import { useEffect, useState } from "react";
import type { DevStatus } from "@/lib/types";
import { serviceState, stacksSummary } from "./Docker";

const POLL_MS = 5000;

/** Polls one project's dev status; can stop everything it runs and restart its containers. */
export function useServer(name: string, onActivity: () => void) {
  const [dev, setDev] = useState<DevStatus | null>(null);
  const [busy, setBusy] = useState<"stop" | "restart" | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = () => {
      if (document.hidden) return;
      fetch(`/api/dev?project=${encodeURIComponent(name)}`)
        .then((res) => (res.ok ? (res.json() as Promise<DevStatus>) : null))
        .then((s) => {
          if (!cancelled && s) setDev(s);
        })
        .catch(() => {});
    };
    load();
    const timer = setInterval(load, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [name]);

  const post = async (url: string, body: object, fallback: string) => {
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const json = await res.json().catch(() => null);
    if (!res.ok) throw new Error(json?.error ?? fallback);
    setDev(json as DevStatus);
  };

  const run = async (kind: "stop" | "restart") => {
    setBusy(kind);
    setError(null);
    try {
      if (kind === "stop") {
        // The dev process and every container of the project, however they were started.
        await post("/api/dev", { projectName: name, action: "stop" }, "Couldn't stop it");
      } else {
        for (const stack of dev?.stacks ?? []) {
          if (stack.services.some((s) => serviceState(s).up)) {
            await post("/api/docker", { projectName: name, stack: stack.name, dir: stack.dir, action: "restart" }, `Couldn't restart ${stack.name}`);
          }
        }
      }
      onActivity();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const summary = dev ? stacksSummary(dev.stacks) : null;
  const canStop = !!dev && (dev.running || dev.processRunning);
  return { dev, summary, canStop, stop: () => run("stop"), restart: () => run("restart"), busy, error };
}

/** Where it's served: the dev URL, else the ports its containers publish. */
export function Serving({ dev, ports }: { dev: DevStatus | null; ports?: number[] }) {
  if (dev?.url) {
    return (
      <a href={dev.url} target="_blank" rel="noopener noreferrer" className="font-mono text-[12.5px] text-brand-text hover:underline">
        {dev.url.replace(/^https?:\/\//, "")}
      </a>
    );
  }
  if (dev?.task === "install") return <span className="text-fg-2">Installing dependencies</span>;
  if (ports && ports.length > 0) {
    return (
      <span className="font-mono text-[12.5px] text-fg" title="Published container ports on localhost">
        {ports.map((p) => `:${p}`).join("  ")}
      </span>
    );
  }
  return <span className="text-fg-3">{dev ? "—" : "Checking…"}</span>;
}
