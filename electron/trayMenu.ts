import type { UpdateStatus } from "./updateTypes";

/**
 * The menu behind Workbench's icon in the macOS menu bar (the notification
 * area on Windows and Linux): open the app, Preferences, backups, and
 * updates. main.ts turns it into an Electron menu and runs the actions.
 */

export type TrayAction = "open" | "preferences" | "backup" | "restore" | "check" | "install" | "download" | "quit";

export type TrayItem = { label: string; action?: TrayAction; enabled?: boolean } | { separator: true };

const separator = { separator: true } as const;

export function trayMenu(status: UpdateStatus): TrayItem[] {
  return [
    { label: "Open Workbench", action: "open" },
    separator,
    { label: "Preferences…", action: "preferences" },
    { label: "Back Up Settings and Todos…", action: "backup" },
    { label: "Restore from Backup…", action: "restore" },
    separator,
    updateItem(status),
    separator,
    { label: "Quit Workbench", action: "quit" },
  ];
}

function updateItem(status: UpdateStatus): TrayItem {
  switch (status.state) {
    case "idle":
      return { label: "Check for Updates…", action: "check" };
    case "downloading":
      return { label: `Downloading Workbench ${status.version}${status.percent === undefined ? "…" : ` (${status.percent}%)`}`, enabled: false };
    case "ready":
      return { label: `Restart to Update to ${status.version}`, action: "install" };
    case "manual":
      return { label: `Download Workbench ${status.version}…`, action: "download" };
  }
}

/** Whether the icon marks an update that's waiting on you. */
export function trayShowsUpdate(status: UpdateStatus): boolean {
  return status.state === "ready" || status.state === "manual";
}

export function trayTooltip(status: UpdateStatus): string {
  switch (status.state) {
    case "idle":
      return "Workbench";
    case "downloading":
      return `Workbench: downloading ${status.version}`;
    case "ready":
      return `Workbench: ${status.version} is ready to install`;
    case "manual":
      return `Workbench: ${status.version} is available`;
  }
}
