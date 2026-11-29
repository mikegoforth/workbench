import path from "node:path";

/**
 * Right-click menus the page asks for (ContextMenuItem, showContextMenu in preload.ts), checked
 * before main.ts shows them: the page could be anything that loads in the
 * window, so only well-formed lines get through, and the app itself only ever
 * copies text, reveals an absolute path in the file manager, or opens a web page.
 */

export type MenuLine =
  | { separator: true }
  | {
      label: string;
      enabled: boolean;
      effect: { kind: "choose"; id: string } | { kind: "copy"; text: string } | { kind: "reveal"; path: string } | { kind: "url"; url: string };
    };

const MAX_LINES = 30;
const text = (v: unknown, max: number): v is string => typeof v === "string" && v.length > 0 && v.length <= max;

/** The menu's lines, or null if anything in it isn't what the page should send. */
export function contextMenuLines(items: unknown): MenuLine[] | null {
  if (!Array.isArray(items) || items.length === 0 || items.length > MAX_LINES) return null;
  const lines: MenuLine[] = [];
  for (const raw of items as Record<string, unknown>[]) {
    if (!raw || typeof raw !== "object") return null;
    if (raw.separator === true) {
      // No separator first, last, or twice in a row.
      if (lines.length > 0 && !("separator" in lines[lines.length - 1])) lines.push({ separator: true });
      continue;
    }
    if (!text(raw.label, 120)) return null;
    const enabled = raw.enabled !== false;
    if (text(raw.id, 64)) lines.push({ label: raw.label, enabled, effect: { kind: "choose", id: raw.id } });
    else if (text(raw.copy, 4096)) lines.push({ label: raw.label, enabled, effect: { kind: "copy", text: raw.copy } });
    else if (text(raw.reveal, 1024) && path.isAbsolute(raw.reveal)) lines.push({ label: raw.label, enabled, effect: { kind: "reveal", path: raw.reveal } });
    else if (text(raw.url, 2048) && /^https?:\/\//i.test(raw.url)) lines.push({ label: raw.label, enabled, effect: { kind: "url", url: raw.url } });
    else return null;
  }
  while (lines.length > 0 && "separator" in lines[lines.length - 1]) lines.pop();
  return lines.length > 0 ? lines : null;
}
