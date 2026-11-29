import fs from "fs";
import path from "path";
import { sanitizeNotes } from "./notes";
import { sanitizeSettings } from "./settings";
import type { NotesData, SettingsData } from "./types";

/**
 * Backups of Workbench's own data: its settings (projects folders, hidden
 * projects, preferences) and every project's notes and todos, in one JSON
 * file. Not the projects themselves, and not running dev servers. Made and
 * restored from the desktop app's menus.
 */

export const BACKUP_FORMAT = "workbench-backup";
export const BACKUP_VERSION = 1;
/** Far bigger than a real backup (notes and todos are capped): anything larger isn't read. */
export const MAX_BACKUP_BYTES = 50 * 1024 * 1024;

export interface Backup {
  format: typeof BACKUP_FORMAT;
  version: typeof BACKUP_VERSION;
  createdAt: string;
  /** The Workbench version that made it. */
  appVersion: string;
  settings: SettingsData;
  notes: NotesData;
}

/** A backup that can't be read, with a message for people. */
export class BackupError extends Error {}

const SETTINGS_FILE = "settings.json";
const NOTES_FILE = "notes.json";

function readJson(file: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(file, "utf-8"));
  } catch {
    return undefined;
  }
}

/** A backup of the data folder `dir`, holding only what Workbench would read from it. */
export function createBackup(dir: string, appVersion: string, now = new Date()): Backup {
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    createdAt: now.toISOString(),
    appVersion,
    settings: sanitizeSettings(readJson(path.join(dir, SETTINGS_FILE))),
    notes: sanitizeNotes(readJson(path.join(dir, NOTES_FILE))),
  };
}

/** "workbench-backup-2026-11-29.json", by the local date. */
export function backupFileName(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `workbench-backup-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.json`;
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/**
 * A backup file's text, checked. Settings and notes go through the same checks
 * as when Workbench reads its own files, so a restore can't save anything the
 * app wouldn't. Throws a BackupError saying what's wrong.
 */
export function parseBackup(text: string): Backup {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new BackupError("This file isn't a Workbench backup.");
  }
  if (!isObject(raw) || raw.format !== BACKUP_FORMAT) throw new BackupError("This file isn't a Workbench backup.");
  if (typeof raw.version === "number" && raw.version > BACKUP_VERSION) {
    throw new BackupError("This backup was made by a newer version of Workbench. Update Workbench, then restore it.");
  }
  if (raw.version !== BACKUP_VERSION || typeof raw.createdAt !== "string" || Number.isNaN(Date.parse(raw.createdAt)) || !isObject(raw.settings) || !isObject(raw.notes)) {
    throw new BackupError("This Workbench backup is damaged: parts of it are missing.");
  }
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    createdAt: raw.createdAt,
    appVersion: typeof raw.appVersion === "string" ? raw.appVersion.slice(0, 32) : "",
    settings: sanitizeSettings(raw.settings),
    notes: sanitizeNotes(raw.notes),
  };
}

/** Replaces `file` in one step, so a failure part-way leaves the old one. */
function writeJson(file: string, data: unknown) {
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(data, null, 2));
  fs.renameSync(temp, file);
}

/**
 * Replaces the settings and notes in the data folder `dir` with a backup's.
 * What was there is saved first as a backup in dir/backups, so restoring that
 * file undoes it. Returns its path.
 */
export function restoreBackup(dir: string, backup: Backup, appVersion: string, now = new Date()): string {
  const saved = path.join(dir, "backups", `before-restore-${now.toISOString().replace(/[:.]/g, "-")}.json`);
  fs.mkdirSync(path.dirname(saved), { recursive: true });
  fs.writeFileSync(saved, JSON.stringify(createBackup(dir, appVersion, now), null, 2));
  writeJson(path.join(dir, SETTINGS_FILE), backup.settings);
  writeJson(path.join(dir, NOTES_FILE), backup.notes);
  return saved;
}
