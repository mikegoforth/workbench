import fs from "fs";
import path from "path";
import { dataDir } from "./dataDir";
import { sanitizePreferences } from "./preferences";
import { SettingsData } from "./types";

// Lives next to notes.json in the data folder.
const settingsFile = () => path.join(dataDir(), "settings.json");

export function readSettings(): SettingsData {
  try {
    if (!fs.existsSync(settingsFile())) {
      return { hiddenProjects: [], parked: {} };
    }
    const raw = JSON.parse(fs.readFileSync(settingsFile(), "utf-8"));
    const parked: Record<string, string> = {};
    if (raw?.parked && typeof raw.parked === "object") {
      for (const [name, fingerprint] of Object.entries(raw.parked)) {
        if (typeof fingerprint === "string") parked[name] = fingerprint;
      }
    }
    // Only ids from fixed lists, never paths or commands: see preferences.ts.
    const preferences = sanitizePreferences(raw?.preferences);
    return {
      hiddenProjects: Array.isArray(raw?.hiddenProjects)
        ? raw.hiddenProjects.filter((n: unknown) => typeof n === "string")
        : [],
      parked,
      ...(typeof raw?.projectsDir === "string" && path.isAbsolute(raw.projectsDir)
        ? { projectsDir: raw.projectsDir }
        : {}),
      ...(extraProjectDirs(raw?.extraProjectDirs).length > 0 ? { extraProjectDirs: extraProjectDirs(raw?.extraProjectDirs) } : {}),
      ...(typeof raw?.setupCompletedAt === "string" ? { setupCompletedAt: raw.setupCompletedAt } : {}),
      ...(Object.keys(preferences).length > 0 ? { preferences } : {}),
    };
  } catch {
    return { hiddenProjects: [], parked: {} };
  }
}

/** At most this many extra project folders. */
export const MAX_EXTRA_PROJECT_DIRS = 20;

/** Saved extra project folders: absolute paths only, each once, in the order added. */
function extraProjectDirs(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const dirs = raw.filter((d): d is string => typeof d === "string" && d.length <= 1024 && path.isAbsolute(d)).map((d) => path.resolve(d));
  return [...new Set(dirs)].slice(0, MAX_EXTRA_PROJECT_DIRS);
}

export function writeSettings(data: SettingsData): void {
  const dir = path.dirname(settingsFile());
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  fs.writeFileSync(settingsFile(), JSON.stringify(data, null, 2));
}
