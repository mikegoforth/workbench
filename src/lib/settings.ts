import fs from "fs";
import path from "path";
import { dataDir } from "./dataDir";
import { sanitizePreferences } from "./preferences";
import type { RecentProject, SettingsData } from "./types";

// Lives next to notes.json in the data folder.
const settingsFile = () => path.join(dataDir(), "settings.json");

export function readSettings(): SettingsData {
  try {
    if (!fs.existsSync(settingsFile())) {
      return { hiddenProjects: [], parked: {} };
    }
    return sanitizeSettings(JSON.parse(fs.readFileSync(settingsFile(), "utf-8")));
  } catch {
    return { hiddenProjects: [], parked: {} };
  }
}

/** Settings as saved (in settings.json or a backup), keeping only well-formed values. */
export function sanitizeSettings(input: unknown): SettingsData {
  const raw = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const parked: Record<string, string> = {};
  if (raw.parked && typeof raw.parked === "object") {
    for (const [name, fingerprint] of Object.entries(raw.parked)) {
      if (typeof fingerprint === "string") parked[name] = fingerprint;
    }
  }
  // Only ids from fixed lists, never paths or commands: see preferences.ts.
  const preferences = sanitizePreferences(raw.preferences);
  return {
    hiddenProjects: Array.isArray(raw.hiddenProjects) ? raw.hiddenProjects.filter((n: unknown) => typeof n === "string") : [],
    parked,
    ...(typeof raw.projectsDir === "string" && path.isAbsolute(raw.projectsDir) ? { projectsDir: raw.projectsDir } : {}),
    ...(extraProjectDirs(raw.extraProjectDirs).length > 0 ? { extraProjectDirs: extraProjectDirs(raw.extraProjectDirs) } : {}),
    ...(recentProjects(raw.recentProjects).length > 0 ? { recentProjects: recentProjects(raw.recentProjects) } : {}),
    ...(typeof raw.setupCompletedAt === "string" ? { setupCompletedAt: raw.setupCompletedAt } : {}),
    ...(Object.keys(preferences).length > 0 ? { preferences } : {}),
  };
}

/** At most this many extra project folders. */
export const MAX_EXTRA_PROJECT_DIRS = 20;

/** Saved extra project folders: absolute paths only, each once, in the order added. */
function extraProjectDirs(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const dirs = raw.filter((d): d is string => typeof d === "string" && d.length <= 1024 && path.isAbsolute(d)).map((d) => path.resolve(d));
  return [...new Set(dirs)].slice(0, MAX_EXTRA_PROJECT_DIRS);
}

/** How many recently opened projects are kept. */
export const MAX_RECENT = 10;

/** Saved recently opened projects: a name and a valid time each, newest first, each name once. */
function recentProjects(raw: unknown): RecentProject[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: RecentProject[] = [];
  for (const r of raw) {
    if (!r || typeof r.name !== "string" || !r.name || r.name === "__proto__" || typeof r.at !== "string" || Number.isNaN(Date.parse(r.at))) continue;
    if (seen.has(r.name)) continue;
    seen.add(r.name);
    out.push({ name: r.name, at: r.at });
  }
  return out.sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, MAX_RECENT);
}

/** `name` opened now: first in the list, once. */
export function withRecent(list: RecentProject[], name: string, at = new Date().toISOString()): RecentProject[] {
  return [{ name, at }, ...list.filter((r) => r.name !== name)].slice(0, MAX_RECENT);
}

export function writeSettings(data: SettingsData): void {
  const dir = path.dirname(settingsFile());
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  fs.writeFileSync(settingsFile(), JSON.stringify(data, null, 2));
}
