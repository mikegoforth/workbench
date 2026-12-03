import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import { rejectNonLocal } from "@/lib/guard";
import { resolveProjectDir } from "@/lib/paths";
import { compareUpstream, fetchRemotes, GitError, gitHistory, pullFastForward, pushBranch, rebaseOnUpstream, undoRebase } from "@/lib/gitinfo";
import { scanProject } from "@/lib/scan";

function resolveRepo(name: unknown): string | null {
  const dir = resolveProjectDir(name);
  return dir && fs.existsSync(path.join(dir, ".git")) ? dir : null;
}

// GET /api/git?project=<name> — recent commits, branches and stashes.
// GET /api/git?project=<name>&view=compare — what a pull would bring in and a push would send.
export async function GET(request: NextRequest) {
  const rejected = rejectNonLocal(request, { write: false });
  if (rejected) return rejected;

  const dir = resolveRepo(request.nextUrl.searchParams.get("project"));
  if (!dir) return NextResponse.json({ error: "Not a git repository" }, { status: 404 });
  try {
    if (request.nextUrl.searchParams.get("view") === "compare") return NextResponse.json(await compareUpstream(dir));
    return NextResponse.json(await gitHistory(dir));
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 500 });
  }
}

const ACTIONS = ["fetch", "pull", "rebase", "push", "undo"] as const;
type Action = (typeof ACTIONS)[number];

// POST /api/git { projectName, action } — returns git's last line and the rescanned project.
//   fetch, pull (fast-forward only), rebase (onto the upstream; returns before/after for undo),
//   push (never forced), undo { before, after } (a rebase, only if the branch hasn't moved).
export async function POST(request: NextRequest) {
  const rejected = rejectNonLocal(request, { write: true });
  if (rejected) return rejected;

  let body: { projectName?: unknown; action?: unknown; before?: unknown; after?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const { projectName, action, before, after } = body ?? {};
  if (!ACTIONS.includes(action as Action)) {
    return NextResponse.json({ error: 'action must be "fetch", "pull", "rebase", "push" or "undo"' }, { status: 400 });
  }
  if (action === "undo" && (typeof before !== "string" || typeof after !== "string")) {
    return NextResponse.json({ error: "undo needs before and after commit ids" }, { status: 400 });
  }
  const dir = resolveRepo(projectName);
  if (typeof projectName !== "string" || !dir) {
    return NextResponse.json({ error: "Not a git repository" }, { status: 404 });
  }

  try {
    if (action === "rebase") {
      const result = await rebaseOnUpstream(dir);
      return NextResponse.json({ ...result, project: await scanProject(projectName, undefined, dir) });
    }
    const output =
      action === "fetch"
        ? await fetchRemotes(dir)
        : action === "pull"
          ? await pullFastForward(dir)
          : action === "push"
            ? await pushBranch(dir)
            : await undoRebase(dir, before as string, after as string);
    return NextResponse.json({ output, project: await scanProject(projectName, undefined, dir) });
  } catch (error) {
    const status = error instanceof GitError ? 409 : 500;
    return NextResponse.json({ error: (error as Error).message }, { status });
  }
}
