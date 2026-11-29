import { connection, NextRequest, NextResponse } from "next/server";
import { rejectNonLocal } from "@/lib/guard";
import { resolveProjectDir } from "@/lib/paths";
import { readSettings, withRecent, writeSettings } from "@/lib/settings";

// GET /api/recent — projects opened in Workbench, most recent first (the Dashboard's Recently opened).
export async function GET(request: NextRequest) {
  await connection();
  const rejected = rejectNonLocal(request, { write: false });
  if (rejected) return rejected;
  return NextResponse.json(readSettings().recentProjects ?? []);
}

// POST /api/recent { project } — note that a project was just opened. Persisted in data/settings.json.
export async function POST(request: NextRequest) {
  const rejected = rejectNonLocal(request, { write: true });
  if (rejected) return rejected;
  let project: unknown;
  try {
    project = (await request.json())?.project;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  if (typeof project !== "string" || !resolveProjectDir(project)) {
    return NextResponse.json({ error: "Unknown project" }, { status: 400 });
  }
  try {
    const settings = readSettings();
    settings.recentProjects = withRecent(settings.recentProjects ?? [], project);
    writeSettings(settings);
    return NextResponse.json(settings.recentProjects);
  } catch (error) {
    return NextResponse.json({ error: "Failed to save settings: " + (error as Error).message }, { status: 500 });
  }
}
