"use client";

import { useEffect, useEffectEvent } from "react";

/*
 * One refresh for the whole app: the top bar's refresh button (and Cmd+R in
 * the desktop app) rescans every project, then tells the page on screen to
 * load its own data again through here. So pages have no refresh buttons of
 * their own; most also reload by themselves on a timer.
 */

const listeners = new Set<() => void>();

/** Ask the page on screen to load its data again. */
export function refreshPage() {
  for (const listener of listeners) listener();
}

/** Run `reload` whenever the top bar's refresh is pressed, while this component is on screen. */
export function useRefresh(reload: () => void) {
  const onRefresh = useEffectEvent(reload);
  useEffect(() => {
    const listener = () => onRefresh();
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);
}
