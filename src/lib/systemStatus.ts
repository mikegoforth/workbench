import { execFile } from "child_process";
import fs from "fs";
import { promisify } from "util";
import { account } from "./account";
import { dataDir } from "./dataDir";
import { daemonFromError } from "./docker";
import { listProjects, projectRoots, tildify } from "./paths";
import type { StatusCheck, StatusState, SystemStatus } from "./types";

// The Status page's checks: can Workbench reach GitHub (GitHub's own status,
// and your access through gh), is Docker running and Git installed, and are
// the project folders and Workbench's data folder there. Each is timed and
// can't hang the rest (timeouts); fixed commands and one fixed URL, nothing
// from a request reaches them. Cached briefly unless asked fresh.

const run = promisify(execFile);
const TTL_MS = 20_000;
/** Slower than this to answer, and the light turns amber. */
export const SLOW_MS = 3_000;
const GITHUB_STATUS = "https://www.githubstatus.com/api/v2/summary.json";

async function timed<T>(fn: () => Promise<T>): Promise<{ ms: number; value?: T; error?: unknown }> {
  const start = performance.now();
  try {
    const value = await fn();
    return { ms: Math.round(performance.now() - start), value };
  } catch (error) {
    return { ms: Math.round(performance.now() - start), error };
  }
}

const stderrOf = (e: unknown) => ((e as { stderr?: string }).stderr ?? (e as Error).message ?? "").trim();
const lastLine = (text: string) => text.split("\n").filter(Boolean).pop() ?? text;
const slow = (ms: number): { state: StatusState; note: string } | null => (ms > SLOW_MS ? { state: "warn", note: `slow to answer (${(ms / 1000).toFixed(1)} s)` } : null);

// ---- GitHub's own status ----------------------------------------------------

interface StatuspageSummary {
  status?: { indicator?: string; description?: string };
  components?: { name?: string; status?: string; group?: boolean }[];
}

const COMPONENT_STATUS: Record<string, string> = {
  degraded_performance: "degraded",
  partial_outage: "partial outage",
  major_outage: "major outage",
  under_maintenance: "maintenance",
};

/** githubstatus.com's summary as a light: its overall indicator, and the parts of GitHub that aren't operational. */
export function parseGitHubStatus(json: StatuspageSummary): Pick<StatusCheck, "state" | "summary" | "detail"> {
  const indicator = json.status?.indicator ?? "none";
  const affected = (json.components ?? [])
    .filter((c) => c.name && !c.group && c.status && c.status !== "operational" && COMPONENT_STATUS[c.status])
    .map((c) => `${c.name}: ${COMPONENT_STATUS[c.status!]}`);
  const state: StatusState = indicator === "major" || indicator === "critical" ? "bad" : indicator === "minor" || affected.length > 0 ? "warn" : "ok";
  return { state, summary: json.status?.description || (state === "ok" ? "All Systems Operational" : "Some systems affected"), ...(affected.length ? { detail: affected.join(" · ") } : {}) };
}

async function githubService(): Promise<StatusCheck> {
  const base = { id: "github-service", group: "connectivity" as const, name: "GitHub", fix: { kind: "link" as const, label: "githubstatus.com", url: "https://www.githubstatus.com" } };
  const r = await timed(async () => {
    const res = await fetch(GITHUB_STATUS, { signal: AbortSignal.timeout(6_000), headers: { accept: "application/json" } });
    if (!res.ok) throw new Error(`githubstatus.com answered ${res.status}`);
    return (await res.json()) as StatuspageSummary;
  });
  if (r.error) {
    const timedOut = (r.error as Error).name === "TimeoutError";
    return { ...base, state: "bad", summary: "Couldn't reach GitHub's status page", detail: timedOut ? "No answer in 6 seconds. Check your internet connection." : `${(r.error as Error).message}. Check your internet connection.`, ms: r.ms };
  }
  const parsed = parseGitHubStatus(r.value!);
  const isSlow = parsed.state === "ok" ? slow(r.ms) : null;
  return { ...base, ...parsed, ...(isSlow ? { state: isSlow.state, detail: `githubstatus.com was ${isSlow.note}` } : {}), ms: r.ms };
}

// ---- Your GitHub access, through gh --------------------------------------------

interface RateResource {
  limit?: number;
  remaining?: number;
  reset?: number;
}

/** `gh api rate_limit` as a light: GraphQL (what Workbench uses most) and REST, what's left and when it resets. */
export function parseRateLimit(json: { resources?: { core?: RateResource; graphql?: RateResource } }): Pick<StatusCheck, "state" | "detail" | "resetsAt"> & { low: boolean; out: boolean } {
  const parts: [string, RateResource | undefined][] = [
    ["GraphQL", json.resources?.graphql],
    ["REST", json.resources?.core],
  ];
  const known = parts.filter((p): p is [string, Required<RateResource>] => typeof p[1]?.limit === "number" && typeof p[1]?.remaining === "number" && p[1].limit > 0);
  const n = (x: number) => x.toLocaleString("en-US");
  const out = known.some(([, r]) => r.remaining === 0);
  const low = known.some(([, r]) => r.remaining / r.limit < 0.1);
  // The reset that matters: the scarcest one's.
  const scarce = [...known].sort((a, b) => a[1].remaining / a[1].limit - b[1].remaining / b[1].limit)[0];
  return {
    state: out ? "bad" : low ? "warn" : "ok",
    detail: known.map(([name, r]) => `${name} ${n(r.remaining)} of ${n(r.limit)} left`).join(" · ") || undefined,
    ...(scarce && (low || out) ? { resetsAt: new Date(scarce[1].reset * 1000).toISOString() } : {}),
    low,
    out,
  };
}

async function githubAccess(): Promise<StatusCheck> {
  const base = { id: "github-access", group: "connectivity" as const, name: "Your GitHub access" };
  const r = await timed(() => run("gh", ["api", "rate_limit"], { timeout: 10_000, windowsHide: true }));
  if (r.error) {
    const err = r.error as NodeJS.ErrnoException & { killed?: boolean };
    if (err.code === "ENOENT") {
      return { ...base, state: "off", summary: "GitHub CLI isn't installed", detail: "Without it there's no CI, pull requests or review requests.", fix: { kind: "link", label: "Get GitHub CLI", url: "https://cli.github.com/" } };
    }
    const text = stderrOf(r.error);
    if (/auth login|not logged in|HTTP 401|bad credentials/i.test(text)) {
      return { ...base, state: "bad", summary: "Not signed in", detail: "gh isn't signed in to GitHub.", fix: { kind: "command", command: "gh auth login" }, ms: r.ms };
    }
    return { ...base, state: "bad", summary: "Can't reach the GitHub API", detail: err.killed ? "No answer in 10 seconds." : lastLine(text), ms: r.ms };
  }
  let rate: ReturnType<typeof parseRateLimit>;
  try {
    rate = parseRateLimit(JSON.parse(String((r.value as { stdout: string }).stdout)));
  } catch {
    rate = { state: "ok", low: false, out: false };
  }
  const who = await account().catch(() => null);
  const signedIn = who?.source === "github" && who.login ? `Signed in as ${who.login}` : "Signed in";
  const isSlow = rate.state === "ok" ? slow(r.ms) : null;
  const summary = rate.out ? "Rate limit used up" : rate.low ? "Rate limit nearly used up" : isSlow ? `${signedIn}, ${isSlow.note}` : signedIn;
  return { ...base, state: isSlow?.state ?? rate.state, summary, detail: rate.detail, resetsAt: rate.resetsAt, ms: r.ms };
}

// ---- This computer -----------------------------------------------------------

async function docker(): Promise<StatusCheck> {
  const base = { id: "docker", group: "computer" as const, name: "Docker" };
  const r = await timed(() => run("docker", ["version", "--format", "{{.Server.Version}}"], { timeout: 6_000, windowsHide: true }));
  if (!r.error) {
    const version = String((r.value as { stdout: string }).stdout).trim();
    const isSlow = slow(r.ms);
    return { ...base, state: isSlow?.state ?? "ok", summary: isSlow ? `Running, ${isSlow.note}` : "Running", detail: version ? `Engine ${version}` : undefined, ms: r.ms };
  }
  const d = daemonFromError(r.error);
  if (d.state === "missing") return { ...base, state: "off", summary: "Not installed", detail: "Projects with a compose file need it to run.", fix: { kind: "link", label: "Get Docker", url: "https://docs.docker.com/get-started/get-docker/" } };
  if (d.state === "stopped") return { ...base, state: "warn", summary: "Not running", detail: d.message ?? undefined, fix: d.app ? { kind: "start-docker" } : d.startCommand ? { kind: "command", command: d.startCommand } : undefined, ms: r.ms };
  return { ...base, state: "bad", summary: "Not working", detail: d.message ?? undefined, ms: r.ms };
}

async function git(): Promise<StatusCheck> {
  const base = { id: "git", group: "computer" as const, name: "Git" };
  const r = await timed(() => run("git", ["--version"], { timeout: 5_000, windowsHide: true }));
  if (r.error) {
    return (r.error as NodeJS.ErrnoException).code === "ENOENT"
      ? { ...base, state: "bad", summary: "Not installed", detail: "Workbench reads every project's branch and changes with it.", fix: { kind: "link", label: "Get Git", url: "https://git-scm.com/downloads" } }
      : { ...base, state: "bad", summary: "Not working", detail: lastLine(stderrOf(r.error)) };
  }
  return { ...base, state: "ok", summary: "Installed", detail: String((r.value as { stdout: string }).stdout).trim().replace(/^git version /, "Version ") };
}

// ---- Workbench -----------------------------------------------------------------

function folders(): StatusCheck {
  const base = { id: "folders", group: "workbench" as const, name: "Project folders" };
  const roots = projectRoots();
  const missing = roots.filter((dir) => {
    try {
      return !fs.statSync(dir).isDirectory();
    } catch {
      return true;
    }
  });
  let projects = 0;
  try {
    projects = listProjects().projects.length;
  } catch {
    // The main folder is missing: said below.
  }
  if (missing.length > 0) {
    return {
      ...base,
      state: "bad",
      summary: `${missing.map(tildify).join(", ")} ${missing.length === 1 ? "is" : "are"} missing`,
      detail: `${projects} projects found in the rest.`,
      fix: { kind: "page", view: "preferences", label: "Preferences" },
    };
  }
  return { ...base, state: "ok", summary: `${projects} projects`, detail: roots.map(tildify).join(" · ") };
}

function data(): StatusCheck {
  const base = { id: "data", group: "workbench" as const, name: "Workbench data" };
  const dir = dataDir();
  try {
    fs.accessSync(dir, fs.constants.W_OK);
    return { ...base, state: "ok", summary: "Saving normally", detail: `Settings, notes and todos in ${tildify(dir)}` };
  } catch (e) {
    return { ...base, state: "bad", summary: "Can't save", detail: `${tildify(dir)}: ${(e as Error).message}` };
  }
}

// ---- All of them ---------------------------------------------------------------

let cache: { at: number; value: SystemStatus } | null = null;

/** Every check, in the page's order. Cached for 20 seconds unless `fresh`. */
export async function systemStatus({ fresh = false } = {}): Promise<SystemStatus> {
  if (!fresh && cache && Date.now() - cache.at < TTL_MS) return cache.value;
  const checks = await Promise.all([githubService(), githubAccess(), docker(), git(), Promise.resolve(folders()), Promise.resolve(data())]);
  const value = { checkedAt: new Date().toISOString(), checks };
  cache = { at: Date.now(), value };
  return value;
}
