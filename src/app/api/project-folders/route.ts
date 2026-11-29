import fs from "fs";
import path from "path";
import { connection, NextRequest, NextResponse } from "next/server";
import { rejectNonLocal } from "@/lib/guard";
import { listProjects, projectRoots, tildify, validateExtraProjectsDir } from "@/lib/paths";
import { readSettings, writeSettings } from "@/lib/settings";
import type { ProjectFolderInfo } from "@/lib/types";

/** Every projects folder, main first, with how many projects each gives and which names it had to leave out. */
function describe(): ProjectFolderInfo[] {
  let listed: ReturnType<typeof listProjects> = { projects: [], skipped: [] };
  try {
    listed = listProjects();
  } catch {
    // The main folder is missing; each row says whether its folder exists.
  }
  const hidden = new Set(readSettings().hiddenProjects);
  return projectRoots().map((dir, i) => {
    let exists = false;
    try {
      exists = fs.statSync(dir).isDirectory();
    } catch {}
    return {
      dir,
      display: tildify(dir),
      main: i === 0,
      exists,
      projects: listed.projects.filter((p) => p.root === dir).length,
      hidden: listed.projects.filter((p) => p.root === dir && hidden.has(p.name)).length,
      renamed: listed.projects.filter((p) => p.root === dir && p.name !== p.folder).map((p) => ({ folder: p.folder, name: p.name })),
      skipped: listed.skipped.filter((p) => p.root === dir).map((p) => p.folder),
    };
  });
}

async function readDir(request: NextRequest): Promise<{ dir: unknown } | NextResponse> {
  try {
    const body = await request.json();
    return { dir: body?.dir };
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
}

function save(extra: string[]): NextResponse {
  try {
    const settings = readSettings();
    if (extra.length) settings.extraProjectDirs = extra;
    else delete settings.extraProjectDirs;
    writeSettings(settings);
    return NextResponse.json(describe());
  } catch (error) {
    return NextResponse.json({ error: "Failed to save settings: " + (error as Error).message }, { status: 500 });
  }
}

// GET /api/project-folders — the folders scanned for projects: the main one, then the ones added in Preferences.
export async function GET(request: NextRequest) {
  await connection();
  const rejected = rejectNonLocal(request, { write: false });
  if (rejected) return rejected;
  return NextResponse.json(describe());
}

// POST /api/project-folders { dir } — add a folder of projects (each of its folders becomes a project).
export async function POST(request: NextRequest) {
  const rejected = rejectNonLocal(request, { write: true });
  if (rejected) return rejected;
  const body = await readDir(request);
  if (body instanceof NextResponse) return body;
  const checked = validateExtraProjectsDir(body.dir);
  if ("error" in checked) return NextResponse.json({ error: checked.error }, { status: 400 });
  return save([...(readSettings().extraProjectDirs ?? []), checked.dir]);
}

// DELETE /api/project-folders { dir } — stop scanning a folder added in Preferences. Its projects' folders are left as they are.
export async function DELETE(request: NextRequest) {
  const rejected = rejectNonLocal(request, { write: true });
  if (rejected) return rejected;
  const body = await readDir(request);
  if (body instanceof NextResponse) return body;
  const extra = readSettings().extraProjectDirs ?? [];
  const dir = typeof body.dir === "string" && path.isAbsolute(body.dir) ? path.resolve(body.dir) : null;
  if (!dir || !extra.includes(dir)) return NextResponse.json({ error: "Not an added projects folder" }, { status: 400 });
  return save(extra.filter((d) => d !== dir));
}
