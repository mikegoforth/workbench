import { execFile } from "child_process";
import { promisify } from "util";
import { githubRepoFor, projectFolders, type GitHubRepo } from "./overview";
import type { CheckState, CiCheck, CiErrorReason, CiLog, CiStatus, CiTarget } from "./types";

// CI for every GitHub repo in the projects folder, through the user's own `gh`
// login: each repo's checked-out branch and default branch, plus your open pull
// requests, in one GraphQL call. Repo and branch names travel as -f fields,
// never inside the query. A log or re-run only goes ahead for a failing Actions
// run this module itself got from GitHub, and gh gets the repo as GitHub spelled
// it, so nothing from a request reaches gh unchecked.

const run = promisify(execFile);
const TTL_MS = 60_000;
/** Your open PRs the page covers. */
export const PR_LIMIT = 50;
/** Lines kept per step of a failed log: the end is where the error is. */
export const LOG_LINES = 200;

export class CiError extends Error {
  constructor(
    public status: number,
    public reason: CiErrorReason,
    message: string
  ) {
    super(message);
  }
}

const FAILED_CONCLUSIONS = new Set(["FAILURE", "TIMED_OUT", "CANCELLED", "ACTION_REQUIRED", "STARTUP_FAILURE"]);

const COMMIT_FRAGMENT = `fragment commit on Commit {
  oid url messageHeadline committedDate
  statusCheckRollup {
    state
    contexts(first: 100) {
      totalCount
      nodes {
        __typename
        ... on CheckRun { name status conclusion detailsUrl checkSuite { workflowRun { databaseId createdAt url workflow { name } } } }
        ... on StatusContext { context state targetUrl }
      }
    }
  }
}`;

/** The query for `count` repos (variables o<i>, n<i>, b<i>): their checked-out and default branches, and your open PRs. */
export function ciQuery(count: number): string {
  const vars = Array.from({ length: count }, (_, i) => `$o${i}: String!, $n${i}: String!, $b${i}: String!`).join(", ");
  const repos = Array.from(
    { length: count },
    (_, i) => `  r${i}: repository(owner: $o${i}, name: $n${i}) {
    nameWithOwner
    defaultBranchRef { name target { ... on Commit { ...commit } } }
    ref(qualifiedName: $b${i}) { name target { ... on Commit { ...commit } } }
  }`
  ).join("\n");
  return `query${count ? `(${vars})` : ""} {
  viewer { login }
${repos}
  prs: search(type: ISSUE, first: ${PR_LIMIT}, query: "is:open is:pr author:@me archived:false sort:updated-desc") {
    nodes { ... on PullRequest { number title url headRefName repository { nameWithOwner } commits(last: 1) { nodes { commit { ...commit } } } } }
  }
}
${COMMIT_FRAGMENT}`;
}

// ---- GitHub's answer ----

type Context =
  | {
      __typename: "CheckRun";
      name: string;
      status: string;
      conclusion: string | null;
      detailsUrl: string | null;
      checkSuite: { workflowRun: { databaseId: number; createdAt: string; url: string; workflow: { name: string } | null } | null } | null;
    }
  | { __typename: "StatusContext"; context: string; state: string; targetUrl: string | null };

interface Commit {
  oid: string;
  url: string;
  messageHeadline: string;
  committedDate: string;
  statusCheckRollup: { state: CheckState; contexts: { totalCount: number; nodes: (Context | null)[] } } | null;
}

interface Ref {
  name: string;
  /** Empty for a ref that doesn't point at a commit. */
  target: Partial<Commit> | null;
}

interface RepoNode {
  nameWithOwner: string;
  defaultBranchRef: Ref | null;
  ref: Ref | null;
}

/** Empty ({}) for a result the login can't read. */
interface PrNode {
  number?: number;
  title: string;
  url: string;
  headRefName: string;
  repository: { nameWithOwner: string };
  commits?: { nodes: ({ commit: Commit } | null)[] };
}

/** The `data` of the query's response: viewer, r0…rN (null for a repo the login can't see) and prs. */
export interface CiData {
  viewer?: { login: string };
  prs?: { nodes: (PrNode | null)[] } | null;
  [alias: string]: unknown;
}

const isCommit = (t: Partial<Commit> | null | undefined): t is Commit => !!t?.oid;

/** A commit's checks that aren't passing: failing first, then still running, each by name. */
function checksOf(commit: Commit): CiCheck[] {
  const out: CiCheck[] = [];
  for (const c of commit.statusCheckRollup?.contexts.nodes ?? []) {
    if (c?.__typename === "CheckRun") {
      const state = c.status !== "COMPLETED" ? "pending" : c.conclusion && FAILED_CONCLUSIONS.has(c.conclusion) ? "failing" : null;
      if (!state) continue;
      const wr = c.checkSuite?.workflowRun;
      out.push({
        name: c.name,
        state,
        url: c.detailsUrl,
        run: wr ? { id: wr.databaseId, workflow: wr.workflow?.name ?? "Workflow", url: wr.url, createdAt: wr.createdAt } : null,
      });
    } else if (c?.__typename === "StatusContext") {
      const state = c.state === "PENDING" || c.state === "EXPECTED" ? "pending" : c.state === "FAILURE" || c.state === "ERROR" ? "failing" : null;
      if (state) out.push({ name: c.context, state, url: c.targetUrl, run: null });
    }
  }
  return out.sort((a, b) => (a.state === b.state ? a.name.localeCompare(b.name) : a.state === "failing" ? -1 : 1));
}

type TargetBase = Omit<CiTarget, "title" | "url" | "sha" | "committedAt" | "state" | "checks" | "total">;

const toTarget = (base: TargetBase, c: Commit): CiTarget => ({
  ...base,
  title: c.messageHeadline,
  url: c.url,
  sha: c.oid,
  committedAt: c.committedDate,
  state: c.statusCheckRollup?.state ?? null,
  checks: checksOf(c),
  total: c.statusCheckRollup?.contexts.totalCount ?? 0,
});

/**
 * The page's rows from the query's answer: each repo's checked-out branch, its
 * default branch (once per repo, and not again when it's the one checked out),
 * then your open PRs. A PR whose head is a commit already listed as a branch is
 * folded into that row rather than shown twice.
 */
export function toCiStatus(data: CiData, repos: GitHubRepo[], fetchedAt = new Date().toISOString(), warning: string | null = null): CiStatus {
  const targets: CiTarget[] = [];
  const byKey = new Map<string, CiTarget>();
  const projectOf = new Map<string, string>();
  const add = (t: CiTarget) => {
    if (byKey.has(t.key)) return;
    byKey.set(t.key, t);
    targets.push(t);
  };
  const nodes = repos.map((r, i) => ({ r, node: data[`r${i}`] as RepoNode | null | undefined }));

  // Checked-out branches first, so a default branch that's also checked out is listed as such.
  for (const { r, node } of nodes) {
    if (!node) continue;
    const repo = node.nameWithOwner;
    if (!projectOf.has(repo.toLowerCase())) projectOf.set(repo.toLowerCase(), r.project);
    const cur = node.ref;
    if (cur && isCommit(cur.target)) {
      add(toTarget({ key: `${repo} branch:${cur.name}`, kind: "branch", repo, project: r.project, branch: cur.name, isDefault: cur.name === node.defaultBranchRef?.name, checkedOut: true, pr: null }, cur.target));
    }
  }
  for (const { node } of nodes) {
    const def = node?.defaultBranchRef;
    if (!node || !def || !isCommit(def.target)) continue;
    const repo = node.nameWithOwner;
    add(toTarget({ key: `${repo} branch:${def.name}`, kind: "branch", repo, project: projectOf.get(repo.toLowerCase()) ?? null, branch: def.name, isDefault: true, checkedOut: false, pr: null }, def.target));
  }

  for (const pr of data.prs?.nodes ?? []) {
    const commit = pr?.commits?.nodes[0]?.commit;
    if (!pr?.number || !isCommit(commit)) continue;
    const repo = pr.repository.nameWithOwner;
    const info = { number: pr.number, title: pr.title, url: pr.url };
    const same = targets.find((t) => t.kind === "branch" && t.repo === repo && t.sha === commit.oid);
    if (same) {
      same.pr ??= info;
      continue;
    }
    add(toTarget({ key: `${repo} pr:${pr.number}`, kind: "pr", repo, project: projectOf.get(repo.toLowerCase()) ?? null, branch: pr.headRefName, isDefault: false, checkedOut: false, pr: info }, commit));
  }

  return { viewer: data.viewer?.login ?? "", targets, warning, fetchedAt };
}

// ---- gh ----

const lastLine = (s: string) => s.trim().split("\n").at(-1)!.replace(/^(gh|GraphQL): /, "");

/** A failed gh run as an error the page can explain (the same mapping as pullRequests.ts). */
function ghError(e: unknown): CiError {
  const err = e as NodeJS.ErrnoException & { stderr?: string; killed?: boolean };
  if (err.code === "ENOENT") return new CiError(503, "missing", "GitHub CLI (gh) isn't installed");
  if (err.killed) return new CiError(504, "failed", "GitHub didn't respond in time");
  const stderr = err.stderr ?? "";
  if (/auth login|not logged in|authentication|bad credentials|HTTP 401/i.test(stderr)) {
    return new CiError(401, "signed-out", "GitHub CLI isn't signed in");
  }
  if (/rate limit|submitted too quickly/i.test(stderr)) {
    return new CiError(429, "rate-limited", "GitHub's API rate limit is used up. Try again in a few minutes.");
  }
  return new CiError(502, "failed", lastLine(stderr) || err.message);
}

let cache: { at: number; value: CiStatus } | null = null;
let inflight: Promise<CiStatus> | null = null;
/** Bumped per gh call, so an older call finishing late can't overwrite a newer answer. */
let generation = 0;

async function fetchCi(): Promise<CiStatus> {
  const folders = projectFolders();
  const repos = (await Promise.all(folders.map((p) => githubRepoFor(p.name, p.dir)))).filter((r): r is GitHubRepo => r !== null);
  const args = ["api", "graphql", "-f", `query=${ciQuery(repos.length)}`];
  repos.forEach((r, i) => args.push("-f", `o${i}=${r.owner}`, "-f", `n${i}=${r.name}`, "-f", `b${i}=refs/heads/${r.branch}`));

  let stdout: string;
  let stderr = "";
  try {
    ({ stdout } = await run("gh", args, { timeout: 45_000, maxBuffer: 20 * 1024 * 1024, windowsHide: true }));
  } catch (e) {
    // gh exits non-zero when part of the answer errors (a repo the login can't see) but still prints the rest.
    const err = e as { stdout?: string; stderr?: string };
    if (!err.stdout || !/"viewer"/.test(err.stdout)) throw ghError(e);
    stdout = err.stdout;
    stderr = err.stderr ?? "";
  }

  let body: { data?: CiData; errors?: { message: string }[] };
  try {
    body = JSON.parse(stdout);
  } catch {
    throw new CiError(502, "failed", "Couldn't read GitHub's response");
  }
  if (!body.data?.viewer) throw new CiError(502, "failed", body.errors?.[0]?.message ?? "Couldn't read GitHub's response");
  const problem = body.errors?.[0]?.message ?? (stderr ? lastLine(stderr) : "");
  return toCiStatus(body.data, repos, new Date().toISOString(), problem ? `Some CI couldn't be read: ${problem}` : null);
}

/** CI for each repo's checked-out and default branch, and your open PRs. Cached for a minute unless `fresh`. */
export async function ciStatus({ fresh = false } = {}): Promise<CiStatus> {
  if (!fresh && cache && Date.now() - cache.at < TTL_MS) return cache.value;
  // Two pages asking at once share one gh call.
  if (!fresh && inflight) return inflight;
  const p = fetchCi();
  const gen = ++generation;
  inflight = p;
  try {
    const value = await p;
    if (gen === generation) cache = { at: Date.now(), value };
    return value;
  } finally {
    if (inflight === p) inflight = null;
  }
}

// ---- One failing run: its log, and re-running it ----

const REPO_RE = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9._-]{1,100}$/;

/** A run as a request names it: owner/name and a numeric run id. Null if either isn't well-formed. */
export function parseRun(repo: unknown, id: unknown): { repo: string; id: number } | null {
  const n = typeof id === "number" ? id : typeof id === "string" && /^\d{1,16}$/.test(id) ? Number(id) : NaN;
  if (typeof repo !== "string" || !REPO_RE.test(repo) || !Number.isSafeInteger(n) || n <= 0) return null;
  return { repo, id: n };
}

/**
 * The repo, as GitHub spells it, if the latest CI has a failing Actions run
 * `id` there (asking GitHub again when the cached answer doesn't); else null.
 */
export async function knownFailingRun(repo: string, id: number): Promise<string | null> {
  const find = (s: CiStatus | undefined) =>
    s?.targets.find((t) => t.repo.toLowerCase() === repo.toLowerCase() && t.checks.some((c) => c.state === "failing" && c.run?.id === id))?.repo ?? null;
  return find(cache?.value) ?? find(await ciStatus({ fresh: true }));
}

const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*[A-Za-z]`, "g");
const STAMP = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z ?/;

/**
 * `gh run view --log-failed` output ("job<TAB>step<TAB>timestamp line") as
 * groups per job and step, without timestamps, colour codes or ##[group]
 * markers, keeping the last LOG_LINES lines of each step.
 */
export function parseLog(text: string): CiLog {
  const groups: CiLog["groups"] = [];
  for (const raw of text.split("\n")) {
    if (!raw.trim()) continue;
    const parts = raw.replace(/\r$/, "").split("\t");
    const [job, step, rest] = parts.length >= 3 ? [parts[0], parts[1], parts.slice(2).join("\t")] : ["", "", parts.join("\t")];
    const line = rest.replace(ANSI, "").replace(STAMP, "");
    if (line.startsWith("##[endgroup]")) continue;
    const cleaned = line.replace(/^##\[group\]/, "").replace(/^##\[error\]/, "Error: ").replace(/^##\[warning\]/, "Warning: ");
    let g = groups.at(-1);
    if (!g || g.job !== job || g.step !== step) groups.push((g = { job, step, lines: [], omitted: 0 }));
    g.lines.push(cleaned);
  }
  for (const g of groups) {
    if (g.lines.length > LOG_LINES) {
      g.omitted = g.lines.length - LOG_LINES;
      g.lines = g.lines.slice(-LOG_LINES);
    }
  }
  return { groups };
}

const UNKNOWN_RUN = () => new CiError(404, "unknown-run", "That isn't a failing run in the latest CI. Refresh and try again.");

/** The failed jobs' log of a failing Actions run. */
export async function failedLog(repo: string, id: number): Promise<CiLog> {
  const known = await knownFailingRun(repo, id);
  if (!known) throw UNKNOWN_RUN();
  try {
    const { stdout } = await run("gh", ["run", "view", String(id), "--log-failed", "-R", known], { timeout: 60_000, maxBuffer: 50 * 1024 * 1024, windowsHide: true });
    return parseLog(stdout);
  } catch (e) {
    if (/HTTP 410/.test((e as { stderr?: string }).stderr ?? "")) {
      throw new CiError(410, "expired", "GitHub no longer has this run's logs. It keeps them for 90 days unless the repo says otherwise.");
    }
    throw ghError(e);
  }
}

/** Re-run the failed jobs of a failing Actions run. This starts CI on GitHub. */
export async function rerunFailed(repo: string, id: number): Promise<void> {
  const known = await knownFailingRun(repo, id);
  if (!known) throw UNKNOWN_RUN();
  try {
    await run("gh", ["run", "rerun", String(id), "--failed", "-R", known], { timeout: 60_000, windowsHide: true });
  } catch (e) {
    throw ghError(e);
  }
  // Its checks are running again: the next ask goes to GitHub.
  cache = null;
  generation++;
}
