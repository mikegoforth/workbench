import type { UpdateStatus } from "./updateTypes";

/**
 * The menu behind Workbench's icon in the macOS menu bar (the notification
 * area on Windows and Linux): open the app, its Alerts, the projects that are
 * running (to open or stop), Preferences, backups, updates and Open at Login.
 * main.ts turns it into an Electron menu and runs the actions.
 */

export type TrayAction =
  | "open"
  | "alerts"
  | "open-project"
  | "stop-project"
  | "preferences"
  | "backup"
  | "restore"
  | "check"
  | "install"
  | "download"
  | "login"
  | "quit";

export type TrayItem =
  | {
      label: string;
      action?: TrayAction;
      /** For open-project and stop-project. */
      project?: string;
      enabled?: boolean;
      /** A checkbox item (Open at Login). */
      checked?: boolean;
      submenu?: TrayItem[];
    }
  | { separator: true };

/** What the menu shows besides updates: the Alerts count, running projects, and Open at Login (null where the OS or build can't). */
export interface TrayState {
  alerts: number;
  running: string[];
  openAtLogin: boolean | null;
}

const separator = { separator: true } as const;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function trayMenu(status: UpdateStatus, state: TrayState = { alerts: 0, running: [], openAtLogin: null }): TrayItem[] {
  const running: TrayItem[] = state.running.length
    ? [
        separator,
        { label: `Running (${state.running.length})`, enabled: false },
        ...state.running.map((project): TrayItem => ({
          label: project,
          submenu: [
            { label: "Open", action: "open-project", project },
            { label: "Stop", action: "stop-project", project },
          ],
        })),
      ]
    : [];
  return [
    { label: "Open Workbench", action: "open" },
    ...(state.alerts > 0 ? [{ label: `${plural(state.alerts, "Alert")}…`, action: "alerts" as const }] : []),
    ...running,
    separator,
    { label: "Preferences…", action: "preferences" },
    { label: "Back Up Settings and Todos…", action: "backup" },
    { label: "Restore from Backup…", action: "restore" },
    separator,
    updateItem(status),
    separator,
    ...(state.openAtLogin === null ? [] : [{ label: "Open at Login", action: "login" as const, checked: state.openAtLogin }]),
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

export function trayTooltip(status: UpdateStatus, alerts = 0): string {
  switch (status.state) {
    case "idle":
      return alerts > 0 ? `Workbench: ${plural(alerts, "alert")}` : "Workbench";
    case "downloading":
      return `Workbench: downloading ${status.version}`;
    case "ready":
      return `Workbench: ${status.version} is ready to install`;
    case "manual":
      return `Workbench: ${status.version} is available`;
  }
}
