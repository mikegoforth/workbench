import { describe, expect, it } from "vitest";
import { trayMenu, trayShowsUpdate, trayTooltip, type TrayItem } from "./trayMenu";
import type { UpdateStatus } from "./updateTypes";

const idle: UpdateStatus = { state: "idle", current: "1.0.0" };
const downloading: UpdateStatus = { state: "downloading", current: "1.0.0", version: "1.1.0", percent: 42 };
const ready: UpdateStatus = { state: "ready", current: "1.0.0", version: "1.1.0" };
const manual: UpdateStatus = { state: "manual", current: "1.0.0", version: "1.1.0", url: "https://example.com/release" };

const labels = (items: TrayItem[]) => items.map((item) => ("separator" in item ? "-" : item.label));
const updateItem = (status: UpdateStatus) => trayMenu(status).find((item) => "label" in item && item.action !== "quit" && /Update|Download/.test(item.label));

describe("trayMenu", () => {
  it("opens the app, Preferences and backups, then updates, then quits", () => {
    expect(labels(trayMenu(idle))).toEqual([
      "Open Workbench",
      "-",
      "Preferences…",
      "Back Up Settings and Todos…",
      "Restore from Backup…",
      "-",
      "Check for Updates…",
      "-",
      "Quit Workbench",
    ]);
  });

  it.each([
    [idle, { label: "Check for Updates…", action: "check" }],
    [downloading, { label: "Downloading Workbench 1.1.0 (42%)", enabled: false }],
    [{ ...downloading, percent: undefined }, { label: "Downloading Workbench 1.1.0…", enabled: false }],
    [ready, { label: "Restart to Update to 1.1.0", action: "install" }],
    [manual, { label: "Download Workbench 1.1.0…", action: "download" }],
  ] as const)("offers the update step for %o", (status, item) => {
    expect(updateItem(status)).toEqual(item);
  });
});

describe("the icon", () => {
  it("marks an update only when it's waiting on you", () => {
    expect([idle, downloading, ready, manual].map(trayShowsUpdate)).toEqual([false, false, true, true]);
  });

  it("says what's happening in its tooltip", () => {
    expect([idle, downloading, ready, manual].map(trayTooltip)).toEqual([
      "Workbench",
      "Workbench: downloading 1.1.0",
      "Workbench: 1.1.0 is ready to install",
      "Workbench: 1.1.0 is available",
    ]);
  });
});

describe("the menu's live parts", () => {
  const state = { alerts: 3, running: ["api", "web"], openAtLogin: false };

  it("leads with the Alerts count and the running projects, each to open or stop", () => {
    const items = trayMenu(idle, state);
    expect(labels(items).slice(0, 6)).toEqual(["Open Workbench", "3 Alerts…", "-", "Running (2)", "api", "web"]);
    expect(items[1]).toMatchObject({ action: "alerts" });
    expect(items[3]).toMatchObject({ enabled: false });
    expect(items[4]).toEqual({
      label: "api",
      submenu: [
        { label: "Open", action: "open-project", project: "api" },
        { label: "Stop", action: "stop-project", project: "api" },
      ],
    });
  });

  it("says one alert, and nothing about alerts or running when there are none", () => {
    expect(labels(trayMenu(idle, { ...state, alerts: 1 }))).toContain("1 Alert…");
    const quiet = labels(trayMenu(idle, { alerts: 0, running: [], openAtLogin: null }));
    expect(quiet.some((l) => /Alert|Running/.test(l))).toBe(false);
  });

  it("has Open at Login as a checkbox where the OS allows it, just above Quit", () => {
    const items = trayMenu(idle, { ...state, openAtLogin: true });
    expect(items.at(-2)).toEqual({ label: "Open at Login", action: "login", checked: true });
    expect(labels(trayMenu(idle, { ...state, openAtLogin: null }))).not.toContain("Open at Login");
  });

  it("counts alerts in the tooltip", () => {
    expect(trayTooltip(idle, 2)).toBe("Workbench: 2 alerts");
    expect(trayTooltip(ready, 2)).toBe("Workbench: 1.1.0 is ready to install");
  });
});
