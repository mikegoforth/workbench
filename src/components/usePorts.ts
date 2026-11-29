"use client";

import { useEffect, useState } from "react";
import type { PortsResult } from "@/lib/types";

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
