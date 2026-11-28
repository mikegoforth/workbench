"use client";

import { useEffect, useState, type ReactNode } from "react";
import { ChevronDown, EyeOff, FolderCog, ListChecks, Palette, SlidersHorizontal, type LucideIcon } from "lucide-react";
import { Avatar, Dropdown, Label } from "@heroui/react";
import type { Account } from "@/lib/types";
import { VIEW_TITLE, type View } from "./model";
import { prefLabel, useFollowSystemTheme, useThemeChooser } from "./ThemeSwitch";
import { Button, Count } from "./ui";

/** Up to two letters for the avatar when there's no picture: "Mike Goforth" → MG, "octocat" → O. */
export function initials(account: Account | null): string {
  const words = (account?.name ?? account?.login ?? "").split(/[\s._-]+/).filter(Boolean);
  return words.length === 0 ? "?" : words.slice(0, 2).map((w) => w[0].toUpperCase()).join("");
}

function UserAvatar({ account, size }: { account: Account | null; size: "sm" | "md" }) {
  return (
    <Avatar size={size}>
      {account?.avatarUrl && <Avatar.Image src={account.avatarUrl} alt="" />}
      <Avatar.Fallback>{initials(account)}</Avatar.Fallback>
    </Avatar>
  );
}

type Item = { id: View | "theme"; icon: LucideIcon; label: string; detail?: ReactNode };

/**
 * The top bar's account menu: who you are (your GitHub account through gh, else
 * git's name) and Workbench's settings: Preferences, Color theme, Projects
 * folder, Hidden projects, and Setup when a tool needs fixing (a dot on the
 * avatar says so).
 */
export default function AccountMenu({
  view,
  hiddenCount,
  setupIssues,
  onGo,
}: {
  view: View;
  /** Undefined while the first scan is still counting. */
  hiddenCount: number | undefined;
  setupIssues: number;
  onGo: (view: View) => void;
}) {
  const [account, setAccount] = useState<Account | null>(null);
  useEffect(() => {
    let live = true;
    fetch("/api/account")
      .then((res) => (res.ok ? (res.json() as Promise<Account>) : null))
      .then((a) => {
        if (live && a) setAccount(a);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  const { pref, open: openTheme, picker } = useThemeChooser();
  useFollowSystemTheme(pref);

  const username = account?.login ?? account?.name ?? null;
  const items: Item[] = [
    { id: "preferences", icon: SlidersHorizontal, label: VIEW_TITLE.preferences },
    { id: "theme", icon: Palette, label: "Color theme", detail: prefLabel(pref) },
    { id: "folder", icon: FolderCog, label: VIEW_TITLE.folder },
    { id: "hidden", icon: EyeOff, label: VIEW_TITLE.hidden, detail: hiddenCount !== undefined && <Count>{hiddenCount}</Count> },
    // Setup only when there's something to fix there (or it's open); it's always reachable from search.
    ...(setupIssues > 0 || view === "setup"
      ? [{ id: "setup" as const, icon: ListChecks, label: VIEW_TITLE.setup, detail: setupIssues > 0 && <Count tone="warn">{setupIssues}</Count> }]
      : []),
  ];

  return (
    <>
      <Dropdown>
        <Button variant="plain" size="md" aria-label={`Account and settings${setupIssues ? `: setup has ${setupIssues} to fix` : ""}`} title="Account and settings" className="gap-2 pr-2 pl-0.5">
          <span className="relative">
            <UserAvatar account={account} size="sm" />
            {setupIssues > 0 && <span aria-hidden className="absolute -top-0.5 -right-0.5 size-2.5 rounded-full bg-warn-dot ring-2 ring-sidebar" />}
          </span>
          {username && <span className="hidden max-w-40 truncate text-[13.5px] font-normal text-fg md:inline">{username}</span>}
          <ChevronDown aria-hidden strokeWidth={2} className="text-fg-3" />
        </Button>
        <Dropdown.Popover placement="bottom end" className="min-w-64">
          <div className="flex items-center gap-3 border-b border-line px-3 pt-2 pb-3">
            <UserAvatar account={account} size="md" />
            <div className="min-w-0">
              <p className="truncate text-[14px] font-medium text-fg">{account?.name ?? account?.login ?? "Workbench"}</p>
              <p className="truncate text-[12.5px] text-fg-3">
                {!account ? "…" : account.source === "github" ? `@${account.login} on GitHub` : "GitHub CLI isn't signed in"}
              </p>
            </div>
          </div>
          <Dropdown.Menu aria-label="Settings" className="pt-1" onAction={(key) => (key === "theme" ? openTheme() : onGo(key as View))}>
            {items.map((it) => {
              const Icon = it.icon;
              return (
                <Dropdown.Item key={it.id} id={it.id} textValue={it.label}>
                  <Icon aria-hidden size={16} strokeWidth={2} className="text-fg-2" />
                  <Label>{it.label}</Label>
                  {it.detail && <span className="ml-auto pl-3 text-[12.5px] text-fg-3">{it.detail}</span>}
                </Dropdown.Item>
              );
            })}
          </Dropdown.Menu>
        </Dropdown.Popover>
      </Dropdown>
      {picker}
    </>
  );
}
