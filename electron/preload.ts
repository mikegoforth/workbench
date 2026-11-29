import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";
import type { DesktopPage, UpdateStatus, WorkbenchDesktop } from "./updateTypes";

// The only thing the page can reach in the main process: update status, two
// commands, the menus asking it to open a page, and the title bar's colors.
// Everything else goes through the Next.js server like in a browser.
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
};

// Full screen hides the macOS window buttons, so the top bar gives their space back.
ipcRenderer.on("window:full-screen", (_event: IpcRendererEvent, on: boolean) => {
  document.documentElement.toggleAttribute("data-full-screen", on);
});

contextBridge.exposeInMainWorld("workbench", api);
