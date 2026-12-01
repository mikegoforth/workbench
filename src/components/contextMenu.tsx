"use client";

import { useCallback, useEffect, useState, type MouseEvent } from "react";
import { Dropdown } from "@heroui/react";
import { MenuList, type MenuLine } from "./ui";

/*
 * Right-click menus: the same list as the ⋮ menus (icons, theme colors,
 * arrow keys and type-ahead), opened at the pointer, in the browser and the
 * desktop app alike. A row calls openContextMenu from its onContextMenu, and
 * <ContextMenuHost />, mounted once by Dashboard, shows the menu.
 */

interface OpenMenu {
  label: string;
  lines: MenuLine[];
  x: number;
  y: number;
  id: number;
}

let show: ((menu: OpenMenu) => void) | null = null;
let lastId = 0;

/**
 * Whether the browser's own menu should show instead: right-clicking a text
 * field, text selected in what was clicked, or Shift held (in a browser,
 * which has a menu of its own to fall back to).
 */
function leaveToBrowser(event: MouseEvent): boolean {
  const target = event.target as Element | null;
  if (target?.closest("textarea, select, [contenteditable]:not([contenteditable='false']), input:not([type=checkbox], [type=radio])")) return true;
  const selection = window.getSelection();
  if (selection && !selection.isCollapsed && selection.anchorNode && event.currentTarget.contains(selection.anchorNode)) return true;
  return !window.workbench && event.shiftKey;
}

/**
 * Shows `lines` as a menu at the pointer in place of the browser's own.
 * `label` names the menu for screen readers ("Actions for my-app").
 */
export function openContextMenu(event: MouseEvent, label: string, lines: MenuLine[]) {
  // The innermost menu wins (a port inside a project's row, say): an outer row sees it was handled.
  if (!show || event.defaultPrevented || leaveToBrowser(event)) return;
  event.preventDefault();
  let { clientX: x, clientY: y } = event;
  // Opened from the keyboard (the Menu key, Shift+F10), it may come without a position: open under the row.
  if (x === 0 && y === 0) {
    const box = event.currentTarget.getBoundingClientRect();
    x = box.left + 8;
    y = box.bottom;
  }
  show({ label, lines, x, y, id: ++lastId });
}

/** Copies text for a menu item (Copy Path and the like). */
export function copyText(text: string): void {
  void navigator.clipboard?.writeText(text).catch(() => {});
}

/** Where right-click menus appear. Mount once. */
export function ContextMenuHost() {
  const [menu, setMenu] = useState<OpenMenu | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    show = (next) => {
      setMenu(next);
      setOpen(true);
    };
    return () => {
      show = null;
    };
  }, []);

  const id = menu?.id;
  const close = useCallback(() => {
    setOpen(false);
    // Once it has faded out, take the menu (and its hidden anchor) away, unless another has opened since.
    setTimeout(() => setMenu((m) => (m?.id === id ? null : m)), 400);
  }, [id]);

  // While a menu is open the page behind it is inert, and a right-click
  // anywhere closes it, as a system menu does, rather than opening the
  // browser's menu over it. (A left-click outside closes it already.)
  useEffect(() => {
    if (!open) return;
    const dismiss = (e: Event) => {
      e.preventDefault();
      if (!(e.target instanceof Element && e.target.closest('[role="menu"]'))) close();
    };
    window.addEventListener("contextmenu", dismiss, true);
    return () => window.removeEventListener("contextmenu", dismiss, true);
  }, [open, close]);

  if (!menu) return null;
  return (
    <Dropdown key={menu.id} isOpen={open} onOpenChange={(next) => (next ? setOpen(true) : close())}>
      {/* What the menu is placed against: a point at the click, never shown or tabbed to. */}
      <Dropdown.Trigger
        excludeFromTabOrder
        aria-label={menu.label}
        className="pointer-events-none fixed size-px opacity-0"
        style={{ left: menu.x, top: menu.y }}
      />
      <Dropdown.Popover placement="bottom start" offset={2} className="min-w-52">
        <MenuList label={menu.label} items={menu.lines} />
      </Dropdown.Popover>
    </Dropdown>
  );
}
