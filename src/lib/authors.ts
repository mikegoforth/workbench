import { git } from "./gitinfo";
import type { CommitAuthor } from "./types";

/*
 * Who has committed to a project, for the Projects page's Author filter:
 * the authors of the last 1000 commits on its branch (with .mailmap
 * applied, so one person's two spellings count once), most commits first,
 * and which of them is you by the repo's own git identity. Read again only
 * when the branch moves, so a rescan costs nothing for a quiet repo.
 */

const COMMITS = 1000;
const MAX_AUTHORS = 25;
const FIELD = "\x1f";

/** `git log --format=%aN%x1f%aE` output as authors, by email, with their commit counts. */
export function parseAuthors(stdout: string): CommitAuthor[] {
  const byEmail = new Map<string, { names: Map<string, number>; email: string; commits: number }>();
  for (const line of stdout.split("\n")) {
    const [name, email] = line.split(FIELD);
    if (!name?.trim() && !email?.trim()) continue;
    const key = (email || name).trim().toLowerCase();
    const entry = byEmail.get(key) ?? { names: new Map(), email: (email ?? "").trim(), commits: 0 };
    entry.commits += 1;
    entry.names.set(name.trim(), (entry.names.get(name.trim()) ?? 0) + 1);
    byEmail.set(key, entry);
  }
  return [...byEmail.values()]
    .map((e) => ({ name: [...e.names].sort((a, b) => b[1] - a[1])[0][0] || e.email, email: e.email, commits: e.commits }))
    .sort((a, b) => b.commits - a.commits || a.name.localeCompare(b.name))
    .slice(0, MAX_AUTHORS);
}

/** Marks the author who is the repo's git identity: by email, else (no email set) by name. */
export function markMine(authors: CommitAuthor[], me: { name: string; email: string }): CommitAuthor[] {
  const email = me.email.trim().toLowerCase();
  const name = me.name.trim();
  return authors.map((a) => ((email ? a.email.toLowerCase() === email : !!name && a.name === name) ? { ...a, me: true } : a));
}

const cache = new Map<string, { head: string; authors: CommitAuthor[] }>();

/** The project's recent authors; `head` is its current commit, so the answer is kept until that moves. */
export async function projectAuthors(dir: string, head: string): Promise<CommitAuthor[]> {
  const hit = cache.get(dir);
  if (hit && hit.head === head) return hit.authors;
  const config = (key: string) => git(dir, ["config", key], 5_000).then((r) => r.stdout.trim(), () => "");
  const [log, name, email] = await Promise.all([git(dir, ["log", "-n", String(COMMITS), `--format=%aN${FIELD}%aE`, "HEAD"], 15_000).then((r) => r.stdout), config("user.name"), config("user.email")]);
  const authors = markMine(parseAuthors(log), { name, email });
  cache.set(dir, { head, authors });
  return authors;
}
