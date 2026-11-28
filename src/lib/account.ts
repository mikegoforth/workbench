import { execFile } from "child_process";
import { promisify } from "util";
import type { Account } from "./types";

// Who's using Workbench, for the account menu: the GitHub account `gh` is
// signed in to (username, name, avatar), else git's user.name. Fixed commands;
// nothing from a request reaches them.

const run = promisify(execFile);
/** Signed in: names and avatars rarely change. */
const TTL_MS = 10 * 60_000;
/** Not signed in yet: look again soon, so signing in shows up. */
const RETRY_MS = 60_000;
const AVATAR_HOST = "avatars.githubusercontent.com";

let cache: { at: number; ttl: number; value: Account } | null = null;

/** Only GitHub's own avatar host, over https: the URL ends up in an <img>. */
export function safeAvatar(url: unknown): string | null {
  if (typeof url !== "string") return null;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && u.hostname === AVATAR_HOST ? u.toString() : null;
  } catch {
    return null;
  }
}

async function fromGitHub(): Promise<Account | null> {
  try {
    const { stdout } = await run("gh", ["api", "user"], { timeout: 15_000, windowsHide: true });
    const user = JSON.parse(stdout) as { login?: unknown; name?: unknown; avatar_url?: unknown };
    if (typeof user.login !== "string" || !user.login) return null;
    return {
      source: "github",
      login: user.login,
      name: typeof user.name === "string" && user.name.trim() ? user.name.trim() : null,
      avatarUrl: safeAvatar(user.avatar_url),
    };
  } catch {
    return null;
  }
}

async function fromGit(): Promise<Account | null> {
  try {
    const { stdout } = await run("git", ["config", "--global", "user.name"], { timeout: 5_000, windowsHide: true });
    const name = stdout.trim();
    return name ? { source: "git", login: null, name, avatarUrl: null } : null;
  } catch {
    return null;
  }
}

/** The signed-in GitHub account, else git's name, else nothing. Cached unless `fresh`. */
export async function account({ fresh = false } = {}): Promise<Account> {
  if (!fresh && cache && Date.now() - cache.at < cache.ttl) return cache.value;
  const value = (await fromGitHub()) ?? (await fromGit()) ?? { source: "none", login: null, name: null, avatarUrl: null };
  cache = { at: Date.now(), ttl: value.source === "github" ? TTL_MS : RETRY_MS, value };
  return value;
}
