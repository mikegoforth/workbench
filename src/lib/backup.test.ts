import fs from "fs";
import os from "os";
import path from "path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { BACKUP_FORMAT, BackupError, backupFileName, createBackup, parseBackup, restoreBackup } from "./backup";

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "workbench-backup-")));
const dir = path.join(root, "data");
const projects = path.join(root, "projects");

const todo = { id: "t1", text: "Ship it", done: false, createdAt: "2026-11-28T10:00:00.000Z" };
const settings = { hiddenProjects: ["old"], parked: {}, projectsDir: projects, preferences: { rescan: "5m" } };
const notes = { api: { notes: "Remember the port", todos: [todo] } };

const write = (name: string, data: unknown) => fs.writeFileSync(path.join(dir, name), typeof data === "string" ? data : JSON.stringify(data));
const read = (name: string) => JSON.parse(fs.readFileSync(path.join(dir, name), "utf-8"));
const now = new Date("2026-11-29T09:30:00.000Z");

beforeEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
});

afterAll(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe("createBackup", () => {
  it("holds the settings and notes, marked with its format, time and app version", () => {
    write("settings.json", settings);
    write("notes.json", notes);
    const backup = createBackup(dir, "1.1.0", now);
    expect(backup).toMatchObject({ format: BACKUP_FORMAT, version: 1, createdAt: now.toISOString(), appVersion: "1.1.0", notes });
    expect(backup.settings).toMatchObject({ hiddenProjects: ["old"], projectsDir: projects });
  });

  it("is empty, not an error, before anything was saved", () => {
    expect(createBackup(dir, "1.1.0", now)).toMatchObject({ settings: { hiddenProjects: [], parked: {} }, notes: {} });
  });

  it("leaves out what Workbench itself wouldn't read", () => {
    write("settings.json", { ...settings, projectsDir: "relative/path", extra: "field" });
    write("notes.json", { api: { notes: 42, todos: [todo, { id: 1 }] }, empty: { notes: "", todos: [] } });
    const backup = createBackup(dir, "1.1.0", now);
    expect(backup.settings).not.toHaveProperty("projectsDir");
    expect(backup.settings).not.toHaveProperty("extra");
    expect(backup.notes).toEqual({ api: { notes: "", todos: [todo] } });
  });
});

describe("parseBackup", () => {
  const valid = () => createBackupText();
  function createBackupText(patch: Record<string, unknown> = {}) {
    write("settings.json", settings);
    write("notes.json", notes);
    return JSON.stringify({ ...createBackup(dir, "1.1.0", now), ...patch });
  }

  it("reads back a backup", () => {
    expect(parseBackup(valid())).toEqual(createBackup(dir, "1.1.0", now));
  });

  it.each([
    ["not JSON", "{ nope"],
    ["another app's JSON", JSON.stringify({ hello: "world" })],
    ["a list", "[]"],
  ])("refuses %s", (_name, text) => {
    expect(() => parseBackup(text)).toThrow(new BackupError("This file isn't a Workbench backup."));
  });

  it("asks for an update when a newer Workbench made it", () => {
    expect(() => parseBackup(createBackupText({ version: 2 }))).toThrow(/newer version of Workbench/);
  });

  it.each([{ settings: undefined }, { notes: [] }, { createdAt: "yesterday" }, { version: "1" }])("refuses a damaged backup: %o", (patch) => {
    expect(() => parseBackup(createBackupText(patch))).toThrow(/damaged/);
  });

  it("checks settings and notes the way Workbench reads its own files", () => {
    const text = createBackupText({
      settings: { hiddenProjects: ["a", 1], projectsDir: "../escape", preferences: { editor: "rm -rf /" } },
      notes: { ["__proto__"]: { notes: "x", todos: [] }, api: { notes: "ok", todos: [{ ...todo, extra: true }, { ...todo, text: "x".repeat(2_001) }] } },
      appVersion: "9".repeat(100),
    });
    const backup = parseBackup(text);
    expect(backup.settings).toEqual({ hiddenProjects: ["a"], parked: {} });
    expect(backup.notes).toEqual({ api: { notes: "ok", todos: [todo] } });
    expect(Object.getPrototypeOf(backup.notes)).toBe(Object.prototype);
    expect(backup.appVersion).toHaveLength(32);
  });
});

describe("restoreBackup", () => {
  it("replaces the settings and notes, saving what was there first", () => {
    write("settings.json", settings);
    write("notes.json", notes);
    const before = createBackup(dir, "1.1.0", now);
    const incoming = { ...before, settings: { hiddenProjects: [], parked: {} }, notes: { web: { notes: "", todos: [todo] } } };

    const saved = restoreBackup(dir, incoming, "1.1.0", now);

    expect(read("settings.json")).toEqual(incoming.settings);
    expect(read("notes.json")).toEqual(incoming.notes);
    expect(path.dirname(saved)).toBe(path.join(dir, "backups"));
    expect(path.basename(saved)).toBe("before-restore-2026-11-29T09-30-00-000Z.json");
    // Restoring the saved copy undoes it.
    restoreBackup(dir, parseBackup(fs.readFileSync(saved, "utf-8")), "1.1.0", new Date(now.getTime() + 1000));
    expect(createBackup(dir, "1.1.0", now)).toEqual(before);
  });

  it("leaves no temporary files", () => {
    restoreBackup(dir, createBackup(dir, "1.1.0", now), "1.1.0", now);
    expect(fs.readdirSync(dir).sort()).toEqual(["backups", "notes.json", "settings.json"]);
  });
});

describe("backupFileName", () => {
  it("is dated by the local day", () => {
    expect(backupFileName(new Date(2026, 0, 5, 23, 59))).toBe("workbench-backup-2026-01-05.json");
  });
});
