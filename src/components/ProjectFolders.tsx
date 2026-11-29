"use client";

import { useEffect, useState } from "react";
import { FolderOpen, FolderPlus, LoaderCircle, X } from "lucide-react";
import type { ProjectFolderInfo } from "@/lib/types";
import { Badge, Button, Panel, TextButton } from "./ui";

async function call(method: "GET" | "POST" | "DELETE", dir?: string): Promise<ProjectFolderInfo[]> {
  const res = await fetch("/api/project-folders", {
    method,
    ...(dir !== undefined ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ dir }) } : {}),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.error ?? `Request failed (${res.status})`);
  return body as ProjectFolderInfo[];
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/**
 * Preferences' list of folders that hold projects, like a game launcher's
 * library folders: the main one (set on the Projects folder page) and any
 * added here. Every folder in each one is a project. Adding or removing one
 * rescans; removing never touches the folder itself.
 */
export default function ProjectFolders({ onChangeMain, onChanged }: { onChangeMain: () => void; onChanged: () => void }) {
  const [folders, setFolders] = useState<ProjectFolderInfo[] | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    call("GET")
      .then((f) => live && setFolders(f))
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, []);

  const change = async (method: "POST" | "DELETE", dir: string) => {
    setBusy(method === "POST" ? "add" : dir);
    setError(null);
    try {
      setFolders(await call(method, dir));
      if (method === "POST") setDraft("");
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Panel
      id="prefs-folders"
      title="Project folders"
      icon={FolderOpen}
      description="Folders that hold your projects: every folder inside one is a project. Add more for repos that live elsewhere."
      bodyClassName=""
    >
      {!folders ? (
        <p className="px-5 py-3.5 text-[13px] text-fg-3">{error ?? "Loading…"}</p>
      ) : (
        <ul className="divide-y divide-line border-b border-line">
          {folders.map((f) => (
            <li key={f.dir} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3">
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-[13px] break-all text-fg">{f.display}</span>
                  {f.main && <Badge tone="info">Main</Badge>}
                  {!f.exists && <Badge tone="warn">Folder not found</Badge>}
                </p>
                <p className="mt-0.5 text-[12.5px] text-fg-3">
                  {f.exists ? `${plural(f.projects, "project")}${f.hidden ? `, ${f.hidden} hidden` : ""}` : "Its projects aren't shown until it's back"}
                  {f.renamed.length > 0 && (
                    <span title="A folder above has a project by the same name; that one keeps the plain name and its notes">
                      {" "}
                      · Shown with the folder&apos;s name: {f.renamed.map((r) => r.name).join(", ")}
                    </span>
                  )}
                  {f.skipped.length > 0 && <span> · Left out (name taken): {f.skipped.join(", ")}</span>}
                </p>
              </div>
              {f.main ? (
                <TextButton onClick={onChangeMain}>Change</TextButton>
              ) : (
                <Button
                  size="sm"
                  variant="ghost"
                  icon={busy === f.dir ? LoaderCircle : X}
                  spin={busy === f.dir}
                  disabled={busy !== null}
                  onClick={() => change("DELETE", f.dir)}
                  title="Stop showing this folder's projects. The folder isn't touched."
                >
                  Remove
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <form
        className="flex flex-wrap gap-2 px-5 py-3.5"
        onSubmit={(e) => {
          e.preventDefault();
          if (draft.trim()) change("POST", draft.trim());
        }}
      >
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          aria-label="Folder to add"
          placeholder="~/Documents/repo"
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          className="h-8 min-w-0 flex-1 basis-64 rounded border border-line bg-surface px-3 font-mono text-[13px] text-fg focus:border-brand focus:ring-1 focus:ring-brand focus:outline-none"
        />
        <Button type="submit" icon={busy === "add" ? LoaderCircle : FolderPlus} spin={busy === "add"} disabled={!draft.trim() || busy !== null}>
          Add folder
        </Button>
      </form>
      {error && folders && (
        <p role="alert" className="px-5 pb-3.5 text-[13px] text-bad">
          {error}
        </p>
      )}
    </Panel>
  );
}
