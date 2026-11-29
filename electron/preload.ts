import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from "electron";
import type { DesktopCommand, DesktopPage, UpdateStatus, WorkbenchDesktop } from "./updateTypes";

// What the page can reach in the main process: update status, the menus'
// requests (open a page, search, refresh), right-click menus, the title bar's
// colors, and a dropped folder's path. Everything else goes through the
// Next.js server like in a browser.
const api: WorkbenchDesktop = {
  version: String(ipcRenderer.sendSync("app:version")),
  platform: process.platform === "darwin" || process.platform === "win32" ? process.platform : "linux",
  getUpdate: () => ipcRenderer.invoke("update:get"),
  onUpdate: (listener) => {
    const handler = (_event: IpcRendererEvent, status: UpdateStatus) => listener(status);
    ipcRenderer.on("update:status", handler);
    return () => {
      ipcRenderer.removeListener("update:status", handler);
    };
  },
  installUpdate: () => ipcRenderer.invoke("update:install"),
  checkForUpdates: () => ipcRenderer.invoke("update:check"),
  onOpenPage: (listener) => {
    const handler = (_event: IpcRendererEvent, page: DesktopPage) => listener(page);
    ipcRenderer.on("app:open-page", handler);
    return () => {
      ipcRenderer.removeListener("app:open-page", handler);
    };
  },
  setTitleBarColors: (colors) => ipcRenderer.send("window:title-bar-colors", colors),
  showAppMenu: () => ipcRenderer.send("window:app-menu"),
  onCommand: (listener) => {
    const handler = (_event: IpcRendererEvent, command: DesktopCommand) => listener(command);
    ipcRenderer.on("app:command", handler);
    return () => {
      ipcRenderer.removeListener("app:command", handler);
    };
  },
  showContextMenu: (items, at) => ipcRenderer.invoke("window:context-menu", items, at),
  pathForFile: (file) => webUtils.getPathForFile(file),
  setAlertCount: (count) => ipcRenderer.send("window:alert-count", count),
  onOpenProject: (listener) => {
    const handler = (_event: IpcRendererEvent, project: string) => listener(project);
    ipcRenderer.on("app:open-project", handler);
    return () => {
      ipcRenderer.removeListener("app:open-project", handler);
    };
  },
};

// Full screen hides the macOS window buttons, so the top bar gives their space back.
ipcRenderer.on("window:full-screen", (_event: IpcRendererEvent, on: boolean) => {
  document.documentElement.toggleAttribute("data-full-screen", on);
});

contextBridge.exposeInMainWorld("workbench", api);
