import { execFileSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { markMine, parseAuthors, projectAuthors } from "./authors";

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "workbench-authors-")));
const base = { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: path.join(root, "none") };
const git = (cwd: string, env: Record<string, string>, ...args: string[]) => execFileSync("git", args, { cwd, env: { ...base, ...env }, stdio: "pipe" }).toString().trim();
const as = (name: string, email: string) => ({ GIT_AUTHOR_NAME: name, GIT_AUTHOR_EMAIL: email, GIT_COMMITTER_NAME: name, GIT_COMMITTER_EMAIL: email });

beforeEach(() => {
  vi.stubEnv("GIT_CONFIG_NOSYSTEM", "1");
  vi.stubEnv("GIT_CONFIG_GLOBAL", base.GIT_CONFIG_GLOBAL);
});
afterEach(() => {
  vi.unstubAllEnvs();
});
afterAll(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe("parseAuthors", () => {
  it("counts commits per email, names them by their usual spelling, most commits first", () => {
    const out = ["Ana\x1fana@x.io", "Bo\x1fbo@x.io", "Ana Lima\x1fANA@x.io", "Ana\x1fana@x.io", "", "Cy\x1f"].join("\n");
    expect(parseAuthors(out)).toEqual([
      { name: "Ana", email: "ana@x.io", commits: 3 },
      { name: "Bo", email: "bo@x.io", commits: 1 },
      { name: "Cy", email: "", commits: 1 },
    ]);
  });

  it("keeps the top 25", () => {
    const out = Array.from({ length: 30 }, (_, i) => `P${i}\x1fp${i}@x.io`).join("\n");
    expect(parseAuthors(out)).toHaveLength(25);
  });
});

describe("markMine", () => {
  const authors = [
    { name: "Ana", email: "ana@x.io", commits: 3 },
    { name: "Bo", email: "bo@x.io", commits: 1 },
  ];
  it("marks you by email, whatever its case", () => {
    expect(markMine(authors, { name: "Someone", email: "ANA@x.io" }).map((a) => !!a.me)).toEqual([true, false]);
  });
  it("by name only when no email is set", () => {
    expect(markMine(authors, { name: "Bo", email: "" }).map((a) => !!a.me)).toEqual([false, true]);
    expect(markMine(authors, { name: "", email: "" }).some((a) => a.me)).toBe(false);
  });
});

describe("projectAuthors", () => {
  it("reads a repo's authors and its own identity, and reads again only when the branch moves", async () => {
    const dir = path.join(root, "repo");
    fs.mkdirSync(dir);
    git(dir, {}, "init", "-q", "-b", "main");
    git(dir, {}, "config", "user.email", "me@work.io");
    const commit = (who: Record<string, string>, file: string) => {
      fs.writeFileSync(path.join(dir, file), file);
      git(dir, who, "add", file);
      git(dir, who, "commit", "-q", "-m", file);
      return git(dir, {}, "rev-parse", "HEAD");
    };
    commit(as("Me", "me@work.io"), "a");
    commit(as("Me", "me@work.io"), "b");
    let head = commit(as("Colleague", "col@work.io"), "c");
    const first = await projectAuthors(dir, head);
    expect(first).toEqual([
      { name: "Me", email: "me@work.io", commits: 2, me: true },
      { name: "Colleague", email: "col@work.io", commits: 1 },
    ]);
    // Same HEAD: the kept answer, even if the history were read differently now.
    expect(await projectAuthors(dir, head)).toBe(first);
    head = commit(as("Colleague", "col@work.io"), "d");
    head = commit(as("Colleague", "col@work.io"), "e");
    expect((await projectAuthors(dir, head)).map((a) => [a.name, a.commits])).toEqual([
      ["Colleague", 3],
      ["Me", 2],
    ]);
  });
});
