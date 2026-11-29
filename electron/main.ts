import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  nativeTheme,
  session,
  shell,
  screen,
  Tray,
  utilityProcess,
  type MenuItemConstructorOptions,
  type NativeImage,
  type UtilityProcess,
} from "electron";
import { autoUpdater } from "electron-updater";
import { execFile } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { BackupError, backupFileName, createBackup, MAX_BACKUP_BYTES, parseBackup, restoreBackup, type Backup } from "../src/lib/backup";
import { compareVersions, RELEASES } from "../src/lib/releaseNotes";
import { loginShellPath } from "./shellPath";
import { trayMenu, trayShowsUpdate, trayTooltip, type TrayAction, type TrayItem } from "./trayMenu";
import { windowPlacement, type SavedWindow } from "./windowState";
import { contextMenuLines } from "./contextMenu";
import type { DesktopCommand, DesktopPage, UpdateStatus } from "./updateTypes";

/**
 * The desktop app: runs the Next.js standalone server on a free loopback port
 * with a real shell PATH, shows it in a window, keeps it up to date, and puts
 * an icon in the menu bar (Preferences, backups, updates).
 */

const CHECK_EVERY_MS = 4 * 60 * 60 * 1000;
const SERVER_START_TIMEOUT_MS = 30_000;

// Packaged: copied into Contents/Resources/server. Unpackaged (`npm run desktop`): the build output.
const bundledServerDir = app.isPackaged ? path.join(process.resourcesPath, "server") : path.join(app.getAppPath(), ".next", "standalone");

interface ServerManifest {
  buildId: string;
  /** Path relative to the server folder → SHA-256. */
  files: Record<string, string>;
}

function walk(dir: string, base = dir): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(full, base) : [path.relative(base, full)];
  });
}

/** Files that are missing or differ from the build's manifest (empty when the copy is intact). */
function changedFiles(dir: string, manifest: ServerManifest): string[] {
  return Object.entries(manifest.files)
    .filter(([rel, sha]) => {
      try {
        return createHash("sha256").update(fs.readFileSync(path.join(dir, rel))).digest("hex") !== sha;
      } catch {
        return true;
      }
    })
    .map(([rel]) => rel);
}

/**
 * Where the server runs from. Next writes caches inside its own folder, and a
 * write inside the .app breaks its code signature (macOS then refuses to open
 * a downloaded copy, and signed updates fail to verify). So the packaged app
 * runs a copy in Application Support, one per build.
 *
 * Anything running as this user can edit that copy, so at every launch it's
 * checked against the manifest of SHA-256s made at build time (kept in
 * app.asar, which Electron itself verifies). Changed files mean a fresh copy;
 * files that aren't in the manifest (Next's caches, or anything added) are
 * deleted before the server starts.
 */
function runtimeServerDir(): string {
  if (!app.isPackaged) return bundledServerDir;
  const manifest: ServerManifest = JSON.parse(fs.readFileSync(path.join(__dirname, "server-manifest.json"), "utf-8"));
  const root = path.join(app.getPath("userData"), "server");
  const dir = path.join(root, manifest.buildId);

  const copy = () => {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.cpSync(bundledServerDir, dir, { recursive: true, verbatimSymlinks: true });
  };
  if (!fs.existsSync(dir)) {
    log(`copying server for build ${manifest.buildId}`);
    copy();
  }
  let changed = changedFiles(dir, manifest);
  if (changed.length > 0) {
    log(`server copy differs from the build (${changed.slice(0, 5).join(", ")}${changed.length > 5 ? ", …" : ""}); copying again`);
    copy();
    changed = changedFiles(dir, manifest);
    if (changed.length > 0) {
      throw new Error(`workbench's own files don't match this build (${changed[0]}). Reinstall Workbench from a release download.`);
    }
  }
  for (const rel of walk(dir)) {
    if (!(rel in manifest.files)) fs.rmSync(path.join(dir, rel), { force: true });
  }

  // Earlier builds' copies are no longer needed.
  for (const name of fs.readdirSync(root)) {
    if (name !== manifest.buildId) fs.rmSync(path.join(root, name), { recursive: true, force: true });
  }
  return dir;
}

/** Workbench's settings and todos: the same folder `npm run dev` uses. */
const dataDir = () => path.join(app.getPath("userData"), "data");

let server: UtilityProcess | null = null;
let origin: string | null = null;
let win: BrowserWindow | null = null;
let tray: Tray | null = null;
let quitting = false;
let status: UpdateStatus = { state: "idle", current: app.getVersion() };

/**
 * A secret for this launch only. The server refuses API requests without it,
 * and only this app's window sends it, so other programs on the Mac that find
 * the port can't start scripts or read project files through the API.
 */
const apiToken = randomBytes(32).toString("hex");
const TOKEN_HEADER = "x-workbench-token";

// ---- Logging (macOS ~/Library/Logs/workbench/main.log, Linux ~/.config/workbench/logs/main.log) ----

const logFile = () => path.join(app.getPath("logs"), "main.log");

function log(message: string) {
  try {
    fs.mkdirSync(path.dirname(logFile()), { recursive: true });
    fs.appendFileSync(logFile(), `[${new Date().toISOString()}] ${message}\n`);
  } catch {
    // Logging must never take the app down.
  }
}

// ---- Server ----

/** Listens on `port` (0: any free one) for a moment; resolves with the port, or rejects if it's taken. */
function probePort(port: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.unref();
    probe.on("error", reject);
    probe.listen(port, "127.0.0.1", () => {
      const { port: bound } = probe.address() as net.AddressInfo;
      probe.close(() => resolve(bound));
    });
  });
}

const portFile = () => path.join(app.getPath("userData"), "server-port");

/**
 * The port the last launch used, when it's still free, else a new free one
 * (remembered for next time). The page's address includes the port, and the
 * browser keeps what the page stores (color theme, which release notes you've
 * read, the update prompt) per address, so a new port every launch would
 * forget it all.
 */
async function serverPort(): Promise<number> {
  try {
    const saved = Number(fs.readFileSync(portFile(), "utf-8").trim());
    if (Number.isInteger(saved) && saved >= 1024 && saved <= 65535) return await probePort(saved);
  } catch {
    // No saved port, or it's taken now.
  }
  const port = await probePort(0);
  try {
    fs.mkdirSync(path.dirname(portFile()), { recursive: true });
    fs.writeFileSync(portFile(), String(port));
  } catch (error) {
    log(`couldn't save the server port: ${(error as Error).message}`);
  }
  return port;
}

async function waitUntilUp(url: string) {
  const deadline = Date.now() + SERVER_START_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (!server) throw new Error("The server stopped while starting.");
    try {
      const res = await fetch(`${url}/api/projects-dir`, { headers: { [TOKEN_HEADER]: apiToken } });
      if (res.ok) return;
    } catch {
      // Not listening yet.
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`The server didn't start within ${SERVER_START_TIMEOUT_MS / 1000} seconds.`);
}

async function startServer(): Promise<string> {
  if (!fs.existsSync(path.join(bundledServerDir, "server.js"))) {
    throw new Error(`${path.join(bundledServerDir, "server.js")} is missing. Run "npm run desktop:build" first.`);
  }
  const serverDir = runtimeServerDir();
  const serverJs = path.join(serverDir, "server.js");
  const [port, PATH] = await Promise.all([serverPort(), loginShellPath()]);
  log(`starting server on 127.0.0.1:${port}`);

  server = utilityProcess.fork(serverJs, [], {
    cwd: serverDir,
    serviceName: "Workbench server",
    stdio: "pipe",
    env: {
      ...process.env,
      // Windows apps already get the full PATH (spelled "Path" there); setting
      // PATH as well would give the server two of them.
      ...(process.platform === "win32" ? {} : { PATH }),
      PORT: String(port),
      // Loopback only: nothing else on the network can reach the API.
      HOSTNAME: "127.0.0.1",
      NODE_ENV: "production",
      NEXT_TELEMETRY_DISABLED: "1",
      // The same folder `npm run dev` uses, so both share settings and running dev servers.
      WORKBENCH_DATA_DIR: dataDir(),
      WORKBENCH_API_TOKEN: apiToken,
    },
  });
  server.stdout?.on("data", (chunk) => log(`[server] ${String(chunk).trimEnd()}`));
  server.stderr?.on("data", (chunk) => log(`[server] ${String(chunk).trimEnd()}`));
  server.on("exit", (code) => {
    server = null;
    log(`server exited with code ${code}`);
    if (!quitting) {
      dialog.showErrorBox("Workbench stopped", `Its server exited unexpectedly (code ${code}).\n\nDetails are in ${logFile()}.`);
      app.quit();
    }
  });

  const url = `http://127.0.0.1:${port}`;
  await waitUntilUp(url);
  return url;
}

function stopServer() {
  quitting = true;
  // Dev servers started from workbench run in their own process groups, so they keep running.
  server?.kill();
}

// ---- Window ----

function openExternal(url: string) {
  if (/^(https?|mailto):/i.test(url)) shell.openExternal(url);
}

/**
 * The window's session: every request to the server carries the launch token,
 * and every permission request (camera, microphone, notifications…) is
 * refused, since nothing in workbench uses them.
 */
function secureSession(appOrigin: string) {
  const ses = session.defaultSession;
  ses.webRequest.onBeforeSendHeaders({ urls: ["http://127.0.0.1/*"] }, (details, callback) => {
    if (new URL(details.url).origin === appOrigin) details.requestHeaders[TOKEN_HEADER] = apiToken;
    callback({ requestHeaders: details.requestHeaders });
  });
  ses.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  ses.setPermissionCheckHandler(() => false);
  // Failed API calls from the window go in main.log (a 403 here would mean the token isn't being sent).
  ses.webRequest.onCompleted({ urls: ["http://127.0.0.1/*"] }, (details) => {
    const url = new URL(details.url);
    if (url.origin === appOrigin && url.pathname.startsWith("/api/") && details.statusCode >= 400) {
      log(`[api] ${details.method} ${url.pathname} → ${details.statusCode}`);
    }
  });
}

// ---- The window's frame ----

/** The page's top bar in the desktop app (--appbar-h in globals.css), which is also the title bar. */
const TITLE_BAR_HEIGHT = 48;
const WINDOW_SIZES = { width: 1440, height: 920, minWidth: 820, minHeight: 560 };
const dark = () => nativeTheme.shouldUseDarkColors;

/**
 * macOS and Windows hide the system title bar and draw the window buttons over
 * the page's top bar, as most desktop apps do: the macOS buttons centered at its
 * left, Windows' (in the bar's colors, which the page keeps in step with the
 * theme) at its right. Linux keeps its own title bar: window managers differ too
 * much there.
 */
function titleBarOptions(): Electron.BrowserWindowConstructorOptions {
  if (process.platform === "darwin") {
    return { titleBarStyle: "hidden", trafficLightPosition: { x: 18, y: Math.round((TITLE_BAR_HEIGHT - 14) / 2) } };
  }
  if (process.platform === "win32") {
    return {
      titleBarStyle: "hidden",
      titleBarOverlay: { color: dark() ? "#18181a" : "#f7f7f8", symbolColor: dark() ? "#e6e6ea" : "#1d1d20", height: TITLE_BAR_HEIGHT - 1 },
    };
  }
  return {};
}

const windowStateFile = () => path.join(app.getPath("userData"), "window-state.json");

function readWindowState(): unknown {
  try {
    return JSON.parse(fs.readFileSync(windowStateFile(), "utf-8"));
  } catch {
    return undefined;
  }
}

/** The window's size and place (its size before maximizing or full screen), for next launch. */
function saveWindowState(window: BrowserWindow) {
  const state: SavedWindow = { bounds: window.getNormalBounds(), maximized: window.isMaximized() };
  try {
    fs.writeFileSync(windowStateFile(), JSON.stringify(state));
  } catch (error) {
    log(`couldn't save the window's size: ${(error as Error).message}`);
  }
}

function goBack() {
  const history = win?.webContents.navigationHistory;
  if (history?.canGoBack()) history.goBack();
}

function goForward() {
  const history = win?.webContents.navigationHistory;
  if (history?.canGoForward()) history.goForward();
}

/** Opens the window at `route` (an address in the app, like "/?view=preferences"), where it last was. */
function createWindow(route = "/") {
  if (!origin) return;
  const appOrigin = origin;
  const place = windowPlacement(
    readWindowState(),
    [screen.getPrimaryDisplay(), ...screen.getAllDisplays()].map((d) => d.workArea),
    WINDOW_SIZES
  );
  const window = new BrowserWindow({
    x: place.x,
    y: place.y,
    width: place.width,
    height: place.height,
    minWidth: WINDOW_SIZES.minWidth,
    minHeight: WINDOW_SIZES.minHeight,
    title: "Workbench",
    show: false,
    // The page's --bg, so the window doesn't flash white before it paints.
    backgroundColor: dark() ? "#1b1b1d" : "#f7f7f8",
    ...titleBarOptions(),
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  win = window;
  if (place.maximized) window.maximize();
  window.once("ready-to-show", () => window.show());
  window.webContents.on("did-finish-load", () => {
    log("window loaded");
    window.webContents.send("window:full-screen", window.isFullScreen());
  });
  // GitHub, CI and PR links open in the default browser, never inside the app.
  window.webContents.setWindowOpenHandler(({ url }) => {
    openExternal(url);
    return { action: "deny" };
  });
  window.webContents.on("will-navigate", (event, url) => {
    if (new URL(url).origin !== appOrigin) {
      event.preventDefault();
      openExternal(url);
    }
  });
  // The macOS window buttons disappear in full screen; the page gives their space back.
  window.on("enter-full-screen", () => window.webContents.send("window:full-screen", true));
  window.on("leave-full-screen", () => window.webContents.send("window:full-screen", false));
  // A three-finger swipe (macOS) goes back or forward, as in a browser.
  window.on("swipe", (_event, direction) => {
    if (direction === "right") goBack();
    else if (direction === "left") goForward();
  });
  // Saved as it moves too, so a crash or a forced quit doesn't lose it.
  let saveTimer: NodeJS.Timeout | undefined;
  const saveSoon = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => saveWindowState(window), 500);
  };
  window.on("resize", saveSoon);
  window.on("move", saveSoon);
  window.on("maximize", saveSoon);
  window.on("unmaximize", saveSoon);
  window.on("close", () => {
    clearTimeout(saveTimer);
    saveWindowState(window);
  });
  window.on("closed", () => {
    if (win === window) win = null;
  });
  window.loadURL(new URL(route, appOrigin).href);
}

// Windows: keep the window buttons in the top bar's colors (useTitleBarColors in AppBar.tsx).
const CSS_COLOR = /^(#[0-9a-f]{3,8}|rgba?\([\d.,\s%]+\))$/i;
ipcMain.on("window:title-bar-colors", (event, colors: { background?: unknown; foreground?: unknown }) => {
  if (process.platform !== "win32" || !win || event.sender !== win.webContents) return;
  const { background, foreground } = colors ?? {};
  if (typeof background !== "string" || typeof foreground !== "string" || !CSS_COLOR.test(background) || !CSS_COLOR.test(foreground)) return;
  win.setTitleBarOverlay({ color: background, symbolColor: foreground, height: TITLE_BAR_HEIGHT - 1 });
});

// Right-click menus (contextMenu.ts checks them). The app copies, reveals and opens links
// itself; any other choice goes back to the page. On macOS a menu item's click can arrive
// just after the menu reports it closed, so "nothing chosen" waits a moment.
ipcMain.handle("window:context-menu", (event, items: unknown, at: { x?: unknown; y?: unknown } | undefined) => {
  const window = win;
  const lines = contextMenuLines(items);
  if (!window || event.sender !== window.webContents || !lines) return null;
  return new Promise<string | null>((resolve) => {
    const menu = Menu.buildFromTemplate(
      lines.map((line): MenuItemConstructorOptions => {
        if ("separator" in line) return { type: "separator" };
        const { effect } = line;
        return {
          label: line.label,
          enabled: line.enabled,
          click: () => {
            if (effect.kind === "copy") clipboard.writeText(effect.text);
            else if (effect.kind === "reveal") {
              if (fs.existsSync(effect.path)) shell.showItemInFolder(effect.path);
            } else if (effect.kind === "url") openExternal(effect.url);
            else return resolve(effect.id);
            resolve(null);
          },
        };
      })
    );
    // At the click (page pixels times the zoom), else at the pointer.
    const zoom = window.webContents.getZoomFactor();
    const point = typeof at?.x === "number" && typeof at?.y === "number" && Number.isFinite(at.x) && Number.isFinite(at.y) ? { x: Math.round(at.x * zoom), y: Math.round(at.y * zoom) } : {};
    menu.popup({ window, ...point, callback: () => setTimeout(() => resolve(null), 100) });
  });
});

// Windows: the menus (File, Edit, View, Go), from the top bar's menu button, since a window
// without a system title bar has no menu bar.
ipcMain.on("window:app-menu", (event) => {
  if (process.platform !== "win32" || !win || event.sender !== win.webContents) return;
  Menu.getApplicationMenu()?.popup({ window: win, x: 8, y: TITLE_BAR_HEIGHT });
});

/** Brings the window forward, opening it at `route` if it was closed (macOS keeps running without one). */
function showWindow(route = "/") {
  if (!win) return createWindow(route);
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

/** Shows one of the page's own pages: in the window if it's up, else in a new one that opens there. */
function openPage(page: DesktopPage) {
  const route = `/?view=${page}`;
  if (win && !win.webContents.isLoading()) win.webContents.send("app:open-page", page);
  else if (win && origin) win.loadURL(new URL(route, origin).href);
  showWindow(route);
}

/** The Go and View menus' commands, done by the page (it has the search box and the scan). */
function sendCommand(command: DesktopCommand) {
  if (!win) return;
  showWindow();
  win.webContents.send("app:command", command);
}

/**
 * Brings Workbench in front of other apps, so a dialog opened from the
 * menu-bar icon (while another app is active) isn't hidden behind them.
 */
function focusApp() {
  app.focus({ steal: true });
}

// ---- Updates ----

function setStatus(next: UpdateStatus) {
  status = next;
  win?.webContents.send("update:status", next);
  refreshTray();
}

/** Restarts into a downloaded update. Dev servers started from Workbench keep running. */
function installUpdate() {
  if (status.state !== "ready") return;
  if (status.preview) return void finishPreview(status.version);
  stopServer();
  autoUpdater.quitAndInstall();
}

// ---- Update preview (development builds only) ----

const PREVIEW_STATES = ["ready", "downloading", "manual"] as const;
type PreviewState = (typeof PREVIEW_STATES)[number];

/**
 * `WORKBENCH_UPDATE_PREVIEW=ready npm run desktop` (or downloading, or manual)
 * pretends the newest version in src/lib/releaseNotes.ts is out, with its
 * notes, so the update dialog, the bar at the bottom, the menu-bar icon and
 * its menu can be tried without a release. Nothing is downloaded or
 * installed. Packaged apps ignore it.
 */
const updatePreview: PreviewState | null = app.isPackaged ? null : (PREVIEW_STATES.find((s) => s === process.env.WORKBENCH_UPDATE_PREVIEW) ?? null);

function startUpdatePreview(state: PreviewState) {
  const current = app.getVersion();
  const newest = RELEASES[0];
  const newer = compareVersions(newest.version, current) > 0;
  const offered = {
    current,
    version: newer ? newest.version : `${current}-preview`,
    notes: newer ? { date: newest.date, summary: newest.summary, highlights: newest.highlights, changes: newest.changes } : undefined,
    // This repo's releases page, for the dialog's links.
    releaseUrl: "https://github.com/mikegoforth/workbench/releases",
    preview: true,
  };
  log(`[update] preview: pretending ${offered.version} is out (${state})`);
  if (state === "manual") return setStatus({ state: "manual", ...offered, url: offered.releaseUrl });
  if (state === "ready") return setStatus({ state: "ready", ...offered });
  let percent = 0;
  setStatus({ state: "downloading", ...offered, percent });
  const timer = setInterval(() => {
    percent += 2;
    if (percent < 100) setStatus({ state: "downloading", ...offered, percent });
    else {
      clearInterval(timer);
      setStatus({ state: "ready", ...offered });
    }
  }, 200);
}

/** Restart to update, pretended: says what would happen, then carries on as if it had. */
async function finishPreview(version: string) {
  focusApp();
  await dialog.showMessageBox({ message: "Update preview", detail: `The installed app would now quit, install ${version} and open again. This is a development build, so nothing changes.` });
  setStatus({ state: "idle", current: app.getVersion() });
  win?.webContents.reload();
}

/**
 * Whether an update can install itself, or the app should link to the download.
 * - macOS only installs over an app signed with a Developer ID certificate.
 *   Ad-hoc signed builds still find updates, but link to the download.
 * - Linux: the AppImage replaces itself (APPIMAGE is its path); any other
 *   copy (an unpacked folder) links to the download.
 * - Windows: the installed app updates itself.
 */
function canInstallUpdates(): Promise<boolean> {
  if (!app.isPackaged) return Promise.resolve(false);
  if (process.platform === "linux") return Promise.resolve(!!process.env.APPIMAGE);
  // Windows: the NSIS installer updates in place, signed or not.
  if (process.platform === "win32") return Promise.resolve(true);
  if (process.platform !== "darwin") return Promise.resolve(false);
  const bundle = path.resolve(process.execPath, "..", "..", "..");
  return new Promise((resolve) => {
    execFile("/usr/bin/codesign", ["-dv", "--verbose=2", bundle], (error, _stdout, stderr) => {
      resolve(!error && /Authority=Developer ID Application/.test(String(stderr)));
    });
  });
}

/**
 * The update feed electron-builder wrote into the app, if the build had one.
 * Builds made without WORKBENCH_RELEASES_OWNER/REPO (local builds, forks)
 * have none and never check for updates.
 */
const updateFeedFile = () => path.join(process.resourcesPath, "app-update.yml");
const hasUpdateFeed = () => app.isPackaged && fs.existsSync(updateFeedFile());

/** The release page for a version, from the feed electron-builder baked into the app. */
function releaseUrl(version: string): string {
  try {
    const yml = fs.readFileSync(updateFeedFile(), "utf-8");
    const field = (key: string) => yml.match(new RegExp(`^${key}:\\s*(.+)$`, "m"))?.[1].trim().replace(/^['"]|['"]$/g, "");
    if (field("provider") === "github") return `https://github.com/${field("owner")}/${field("repo")}/releases/tag/v${version}`;
    return field("url") ?? "";
  } catch {
    return "";
  }
}

async function checkForUpdates({ fromMenu = false } = {}) {
  if (!app.isPackaged) {
    if (fromMenu) {
      dialog.showMessageBox({
        message: "This development build doesn't check for updates",
        detail:
          "The installed app checks GitHub's releases when it opens, every 4 hours, and from this menu.\n\n" +
          "To try the update screens here, start it with:\nWORKBENCH_UPDATE_PREVIEW=ready npm run desktop\n(or downloading, or manual)",
      });
    }
    return;
  }
  if (!hasUpdateFeed()) {
    if (fromMenu) dialog.showMessageBox({ message: "This build doesn't check for updates.", detail: "It was built without a release feed, so update it by building or downloading a new version." });
    return;
  }
  try {
    const result = await autoUpdater.checkForUpdates();
    if (fromMenu && !result?.isUpdateAvailable) {
      dialog.showMessageBox({ message: "Workbench is up to date", detail: `You have version ${app.getVersion()}.` });
    }
  } catch (error) {
    log(`[update] check failed: ${(error as Error).stack ?? error}`);
    if (fromMenu) dialog.showMessageBox({ type: "warning", message: "Couldn't check for updates", detail: (error as Error).message });
  }
}

async function setupUpdates() {
  if (!app.isPackaged) {
    if (updatePreview) startUpdatePreview(updatePreview);
    return;
  }
  if (!hasUpdateFeed()) {
    log("[update] no release feed in this build: updates are off");
    return;
  }
  const current = app.getVersion();
  const install = await canInstallUpdates();
  const why =
    process.platform === "darwin"
      ? install ? "signed with a Developer ID" : "not Developer ID signed"
      : process.platform === "win32"
        ? "installed with the Windows installer"
        : install ? "running as an AppImage" : "not an AppImage";
  log(`[update] ${why}: updates ${install ? "install themselves" : "link to their download"}`);

  autoUpdater.autoDownload = install;
  autoUpdater.autoInstallOnAppQuit = install;
  autoUpdater.logger = {
    info: (m: unknown) => log(`[update] ${m}`),
    warn: (m: unknown) => log(`[update] ${m}`),
    error: (m: unknown) => log(`[update] ${m}`),
    debug: () => {},
  };

  let offered: string | null = null;
  const offer = (version: string) => ({ current, version, releaseUrl: releaseUrl(version) || undefined });
  const manual = (version: string) => setStatus({ state: "manual", ...offer(version), url: releaseUrl(version) });

  autoUpdater.on("update-available", (info) => {
    offered = info.version;
    if (install) setStatus({ state: "downloading", ...offer(info.version) });
    else manual(info.version);
  });
  autoUpdater.on("download-progress", (progress) => {
    const percent = Math.round(progress.percent);
    if (status.state === "downloading" && status.percent !== percent) setStatus({ ...status, percent });
  });
  autoUpdater.on("update-downloaded", (info) => setStatus({ state: "ready", ...offer(info.version) }));
  autoUpdater.on("error", (error) => {
    log(`[update] ${error?.stack ?? error}`);
    // Found a version but couldn't download or install it: offer the download instead.
    if (offered && status.state !== "ready") manual(offered);
  });

  checkForUpdates();
  setInterval(checkForUpdates, CHECK_EVERY_MS);
}

ipcMain.on("app:version", (event) => {
  event.returnValue = app.getVersion();
});
ipcMain.handle("update:get", () => status);
ipcMain.handle("update:check", () => checkForUpdates());
ipcMain.handle("update:install", () => installUpdate());

// ---- Backups (settings and todos; see src/lib/backup.ts) ----

const SHOW_FILE = process.platform === "darwin" ? "Show in Finder" : process.platform === "win32" ? "Show in Explorer" : "Show in Folder";
const BACKUP_FILTERS = [{ name: "Workbench backup", extensions: ["json"] }];

async function backUp() {
  focusApp();
  const { canceled, filePath } = await dialog.showSaveDialog({
    title: "Back Up Settings and Todos",
    buttonLabel: "Back Up",
    defaultPath: path.join(app.getPath("documents"), backupFileName()),
    filters: BACKUP_FILTERS,
  });
  if (canceled || !filePath) return;
  try {
    fs.writeFileSync(filePath, JSON.stringify(createBackup(dataDir(), app.getVersion()), null, 2));
    log(`[backup] saved ${filePath}`);
  } catch (error) {
    log(`[backup] couldn't save ${filePath}: ${(error as Error).stack ?? error}`);
    dialog.showMessageBox({ type: "warning", message: "Couldn't back up", detail: (error as Error).message });
    return;
  }
  const { response } = await dialog.showMessageBox({
    message: "Backed up",
    detail: `Your settings and todos are saved in ${filePath}. Restore it from the menu-bar icon or the Workbench menu.`,
    buttons: ["OK", SHOW_FILE],
  });
  if (response === 1) shell.showItemInFolder(filePath);
}

async function restore() {
  focusApp();
  const { canceled, filePaths } = await dialog.showOpenDialog({
    title: "Restore from Backup",
    buttonLabel: "Choose",
    defaultPath: app.getPath("documents"),
    properties: ["openFile"],
    filters: BACKUP_FILTERS,
  });
  const file = filePaths[0];
  if (canceled || !file) return;

  let backup: Backup;
  try {
    if (fs.statSync(file).size > MAX_BACKUP_BYTES) throw new BackupError("This file is too big to be a Workbench backup.");
    backup = parseBackup(fs.readFileSync(file, "utf-8"));
  } catch (error) {
    const detail = error instanceof BackupError ? error.message : `Couldn't read ${path.basename(file)}: ${(error as Error).message}`;
    dialog.showMessageBox({ type: "warning", message: "Couldn't restore", detail });
    return;
  }

  const made = new Date(backup.createdAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
  const { response } = await dialog.showMessageBox({
    type: "question",
    message: "Replace your settings and todos with this backup?",
    detail: `It's from ${made}${backup.appVersion ? ` (Workbench ${backup.appVersion})` : ""}. What you have now is saved first, so you can go back to it.`,
    buttons: ["Restore", "Cancel"],
    defaultId: 0,
    cancelId: 1,
  });
  if (response !== 0) return;

  let saved: string;
  try {
    saved = restoreBackup(dataDir(), backup, app.getVersion());
    log(`[backup] restored ${file}; what was there is in ${saved}`);
  } catch (error) {
    log(`[backup] couldn't restore ${file}: ${(error as Error).stack ?? error}`);
    dialog.showMessageBox({ type: "warning", message: "Couldn't restore", detail: (error as Error).message });
    return;
  }
  // The page reads settings and todos again.
  if (win) win.webContents.reload();
  showWindow();
  const { response: reveal } = await dialog.showMessageBox({
    message: "Restored",
    detail: `What you had before is saved in ${saved}. Restore that file to go back to it.`,
    buttons: ["OK", SHOW_FILE],
  });
  if (reveal === 1) shell.showItemInFolder(saved);
}

// ---- Menu-bar icon (macOS menu bar; the notification area on Windows and Linux) ----

// What the menu shows besides updates (trayMenu.ts): the page's Alerts count, the projects
// running (checked with the server every 20 seconds, so it's right with the window closed),
// and Open at Login, which only an installed macOS or Windows app can set.
let alertCount = 0;
let runningProjects: string[] = [];
const loginItemsWork = () => app.isPackaged && (process.platform === "darwin" || process.platform === "win32");

/** The server's API, as the window calls it (with this launch's token). */
async function serverApi<T>(pathname: string, body?: unknown): Promise<T> {
  if (!origin) throw new Error("Workbench's server isn't running");
  const res = await fetch(new URL(pathname, origin), {
    method: body === undefined ? "GET" : "POST",
    headers: { [TOKEN_HEADER]: apiToken, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = (await res.json().catch(() => null)) as { error?: string } | null;
  if (!res.ok) throw new Error(json?.error ?? `The server answered ${res.status}`);
  return json as T;
}

async function refreshRunning() {
  try {
    const { running } = await serverApi<{ running: string[] }>("/api/dev/running");
    const next = Array.isArray(running) ? running.filter((n): n is string => typeof n === "string").sort((a, b) => a.localeCompare(b)) : [];
    if (next.join("\n") !== runningProjects.join("\n")) {
      runningProjects = next;
      refreshTray();
    }
  } catch (error) {
    log(`[tray] couldn't list running projects: ${(error as Error).message}`);
  }
}

async function stopProject(project: string) {
  try {
    await serverApi("/api/dev", { projectName: project, action: "stop" });
  } catch (error) {
    focusApp();
    dialog.showMessageBox({ type: "warning", message: `Couldn't stop ${project}`, detail: (error as Error).message });
  }
  void refreshRunning();
}

/** Opens a project's page: in the window if it's up, else in a new one that opens there. */
function openProject(project: string) {
  const route = `/?p=${encodeURIComponent(project)}`;
  if (win && !win.webContents.isLoading()) win.webContents.send("app:open-project", project);
  else if (win && origin) win.loadURL(new URL(route, origin).href);
  showWindow(route);
}

const TRAY_ACTIONS: Record<TrayAction, (item: { project?: string }) => void> = {
  open: () => showWindow(),
  alerts: () => openPage("attention"),
  "open-project": ({ project }) => project && openProject(project),
  "stop-project": ({ project }) => project && void stopProject(project),
  login: () => {
    app.setLoginItemSettings({ openAtLogin: !app.getLoginItemSettings().openAtLogin });
    refreshTray();
  },
  preferences: () => openPage("preferences"),
  backup: () => void backUp(),
  restore: () => void restore(),
  check: () => {
    focusApp();
    void checkForUpdates({ fromMenu: true });
  },
  install: installUpdate,
  download: () => {
    if (status.state === "manual") openExternal(status.url || status.releaseUrl || "");
  },
  quit: () => app.quit(),
};

const trayIcons = new Map<boolean, NativeImage>();

/**
 * macOS: a template image (black with transparency, which macOS colors to suit
 * the menu bar). Windows and Linux: the app icon. Each at 1x and 2x, with a
 * second pair marking an update that's waiting. From electron/resources/tray.
 */
function trayIcon(update: boolean): NativeImage {
  const cached = trayIcons.get(update);
  if (cached) return cached;
  const mac = process.platform === "darwin";
  const name = `${mac ? "template" : "color"}${update ? "-update" : ""}`;
  const image = nativeImage.createEmpty();
  for (const scaleFactor of [1, 2]) {
    const png = fs.readFileSync(path.join(__dirname, "tray", `${name}${scaleFactor === 2 ? "@2x" : ""}.png`));
    image.addRepresentation({ scaleFactor, dataURL: `data:image/png;base64,${png.toString("base64")}` });
  }
  if (mac) image.setTemplateImage(true);
  trayIcons.set(update, image);
  return image;
}

function menuItem(item: TrayItem): MenuItemConstructorOptions {
  if ("separator" in item) return { type: "separator" };
  const run = item.action && TRAY_ACTIONS[item.action];
  return {
    label: item.label,
    enabled: item.enabled ?? true,
    ...(item.checked === undefined ? {} : { type: "checkbox" as const, checked: item.checked }),
    ...(item.submenu ? { submenu: item.submenu.map(menuItem) } : {}),
    click: run ? () => run(item) : undefined,
  };
}

function setupTray() {
  try {
    tray = new Tray(trayIcon(false));
  } catch (error) {
    // A Linux desktop without a notification area: the app works without it.
    log(`[tray] no menu-bar icon: ${(error as Error).stack ?? error}`);
    return;
  }
  // Windows: clicking the icon opens Workbench; the menu is on right-click.
  if (process.platform === "win32") tray.on("click", () => showWindow());
  refreshTray();
}

/** The icon, tooltip and menu for the current update status. */
function refreshTray() {
  if (!tray) return;
  const openAtLogin = loginItemsWork() ? app.getLoginItemSettings().openAtLogin : null;
  tray.setImage(trayIcon(trayShowsUpdate(status)));
  tray.setToolTip(trayTooltip(status, alertCount));
  tray.setContextMenu(Menu.buildFromTemplate(trayMenu(status, { alerts: alertCount, running: runningProjects, openAtLogin }).map(menuItem)));
}

// The Alerts count, from the page (the sidebar's badge): on the Dock icon (macOS; the launcher
// on some Linux desktops) and in the menu-bar menu.
ipcMain.on("window:alert-count", (event, count: unknown) => {
  if (!win || event.sender !== win.webContents || typeof count !== "number" || !Number.isInteger(count) || count < 0) return;
  if (count === alertCount) return;
  alertCount = Math.min(count, 9999);
  app.setBadgeCount(alertCount);
  refreshTray();
});

// ---- Menu ----

function buildMenu() {
  const checkForUpdatesItem = { label: "Check for Updates…", click: () => checkForUpdates({ fromMenu: true }) };
  // Also in the menu-bar icon's menu, but that icon can be hidden (behind a
  // MacBook's notch, or on a Linux desktop without a notification area).
  const settingsItems: MenuItemConstructorOptions[] = [
    { label: "Preferences…", accelerator: "CmdOrCtrl+,", click: () => openPage("preferences") },
    { label: "Back Up Settings and Todos…", click: () => void backUp() },
    { label: "Restore from Backup…", click: () => void restore() },
  ];
  // The pages in the sidebar's order, Cmd+1 to Cmd+9 (Ctrl elsewhere), as in most tabbed apps.
  const pages: [DesktopPage, string][] = [
    ["dashboard", "Dashboard"],
    ["projects", "Projects"],
    ["containers", "Containers"],
    ["ports", "Ports"],
    ["attention", "Alerts"],
    ["ci", "Checks"],
    ["pulls", "Pull Requests"],
    ["activity", "Commits"],
    ["todos", "Todos"],
  ];
  const goMenu: MenuItemConstructorOptions = {
    label: "&Go",
    submenu: [
      { label: "Back", accelerator: process.platform === "darwin" ? "Cmd+[" : "Alt+Left", click: goBack },
      { label: "Forward", accelerator: process.platform === "darwin" ? "Cmd+]" : "Alt+Right", click: goForward },
      { type: "separator" },
      // The page handles the key itself (it also takes /), so macOS only shows it here.
      { label: "Go to Project or Page…", accelerator: "CmdOrCtrl+K", registerAccelerator: false, click: () => sendCommand("search") },
      { type: "separator" },
      ...pages.map(([page, label], i): MenuItemConstructorOptions => ({ label, accelerator: `CmdOrCtrl+${i + 1}`, click: () => openPage(page) })),
    ],
  };
  // The standard View menu, with Cmd+R refreshing every project (the top bar's refresh
  // button) rather than reloading the page, which moves to Shift+Cmd+R.
  const viewMenu: MenuItemConstructorOptions = {
    label: "&View",
    submenu: [
      { label: "Refresh Every Project", accelerator: "CmdOrCtrl+R", click: () => sendCommand("rescan") },
      { label: "Reload Window", accelerator: "Shift+CmdOrCtrl+R", click: () => win?.webContents.reload() },
      { role: "toggleDevTools" },
      { type: "separator" },
      { role: "resetZoom" },
      { role: "zoomIn" },
      { role: "zoomOut" },
      { type: "separator" },
      { role: "togglefullscreen" },
    ],
  };
  // Linux and Windows: a window menu bar instead of the macOS app menu.
  if (process.platform !== "darwin") {
    return Menu.buildFromTemplate([
      { label: "&File", submenu: [...settingsItems, { type: "separator" }, checkForUpdatesItem, { type: "separator" }, { role: "quit" }] },
      { role: "editMenu" },
      viewMenu,
      goMenu,
      { label: "&Help", submenu: [{ role: "about" }] },
    ]);
  }
  return Menu.buildFromTemplate([
    {
      label: app.name,
      submenu: [
        { role: "about" },
        checkForUpdatesItem,
        { type: "separator" },
        ...settingsItems,
        { type: "separator" },
        { role: "services" },
        { type: "separator" },
        { role: "hide" },
        { role: "hideOthers" },
        { role: "unhide" },
        { type: "separator" },
        { role: "quit" },
      ],
    },
    { role: "editMenu" },
    viewMenu,
    goMenu,
    { role: "windowMenu" },
  ]);
}

// ---- Lifecycle ----

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => showWindow());

  app.whenReady().then(async () => {
    // `npm run desktop` runs the plain Electron app, so the Dock and dialogs
    // would show Electron's icon. (The packaged app has its own.)
    if (!app.isPackaged) app.dock?.setIcon(path.join(app.getAppPath(), "electron", "resources", "dev-dock.png"));
    Menu.setApplicationMenu(buildMenu());
    try {
      origin = await startServer();
    } catch (error) {
      log(`startup failed: ${(error as Error).stack ?? error}`);
      dialog.showErrorBox("Workbench couldn't start", `${(error as Error).message}\n\nDetails are in ${logFile()}.`);
      stopServer();
      app.quit();
      return;
    }
    secureSession(origin);
    createWindow();
    setupTray();
    void refreshRunning();
    setInterval(() => void refreshRunning(), 20_000);
    setupUpdates();
  });

  // Like other Mac apps: closing the window keeps workbench in the Dock; clicking it reopens.
  // Elsewhere, closing the last window quits (and stops the server).
  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
  app.on("activate", () => {
    if (!win) createWindow();
  });
  app.on("before-quit", stopServer);
}
