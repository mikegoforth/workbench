import type { MouseEvent } from "react";
import type { ContextMenuItem } from "../../electron/updateTypes";
import type { MenuItem } from "./ui";

/**
 * A line in a right-click menu: an action (the same shape as a ⋮ menu's
 * items, so a row's right-click and ⋮ menus match), something the app does
 * itself (copy text, reveal a folder), or null for a divider.
 */
export type ContextLine = MenuItem | { label: string; copy: string } | { label: string; reveal: string } | null;

/** What each OS calls showing a folder in its file manager. */
export function revealLabel(): string {
  const platform = typeof window === "undefined" ? undefined : window.workbench?.platform;
  return platform === "win32" ? "Show in File Explorer" : platform === "linux" ? "Show in Files" : "Reveal in Finder";
}

/**
 * The desktop app shows `lines` as a system right-click menu and runs the
 * chosen action. A browser keeps its own menu.
 */
export function openContextMenu(event: MouseEvent, lines: ContextLine[]) {
  const desktop = window.workbench;
  if (!desktop?.showContextMenu) return;
  event.preventDefault();
  const actions = new Map<string, () => void>();
  const items = lines.map((line, i): ContextMenuItem => {
    if (line === null) return { separator: true };
    if ("copy" in line) return { label: line.label, copy: line.copy };
    if ("reveal" in line) return { label: line.label, reveal: line.reveal };
    if (line.href) return { label: line.label, url: line.href };
    const id = String(i);
    if (line.onSelect) actions.set(id, line.onSelect);
    return { label: line.label, id, enabled: !line.disabled && !!line.onSelect };
  });
  void desktop.showContextMenu(items, { x: event.clientX, y: event.clientY }).then((id) => (id ? actions.get(id)?.() : undefined));
}
