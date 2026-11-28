import { beforeEach, describe, expect, it, vi } from "vitest";

// Neither gh nor git runs: execFile is mocked, and each test decides what they print.
const { runCmd } = vi.hoisted(() => ({ runCmd: vi.fn() }));
vi.mock("child_process", async (importOriginal) => {
  const actual = await importOriginal<typeof import("child_process")>();
  const util = await import("util");
  const execFile = Object.assign(
    () => {
      throw new Error("account.ts only uses the promise form of execFile");
    },
    { [util.promisify.custom]: (...args: unknown[]) => runCmd(...args) }
  );
  return { ...actual, execFile, default: { ...actual, execFile } };
});

async function load() {
  vi.resetModules();
  return import("./account");
}

/** gh and git answer (or fail) as given. */
function answers({ gh, git }: { gh?: unknown; git?: string }) {
  runCmd.mockImplementation(async (cmd: string) => {
    if (cmd === "gh" && gh !== undefined) return { stdout: JSON.stringify(gh), stderr: "" };
    if (cmd === "git" && git !== undefined) return { stdout: `${git}\n`, stderr: "" };
    throw Object.assign(new Error(`${cmd} failed`), { code: 1 });
  });
}

beforeEach(() => {
  runCmd.mockReset();
});

describe("account", () => {
  it("is the GitHub account gh is signed in to", async () => {
    const { account } = await load();
    answers({ gh: { login: "octocat", name: "The Octocat", avatar_url: "https://avatars.githubusercontent.com/u/583231?v=4" }, git: "Someone" });
    expect(await account()).toEqual({ source: "github", login: "octocat", name: "The Octocat", avatarUrl: "https://avatars.githubusercontent.com/u/583231?v=4" });
    expect(runCmd).toHaveBeenCalledWith("gh", ["api", "user"], expect.any(Object));
  });

  it("leaves out a name GitHub doesn't have", async () => {
    const { account } = await load();
    answers({ gh: { login: "octocat", name: null, avatar_url: "https://avatars.githubusercontent.com/u/1" } });
    expect(await account()).toMatchObject({ login: "octocat", name: null });
  });

  it("falls back to git's name when gh isn't signed in", async () => {
    const { account } = await load();
    answers({ git: "Mona Lisa" });
    expect(await account()).toEqual({ source: "git", login: null, name: "Mona Lisa", avatarUrl: null });
  });

  it("is nobody when neither is set", async () => {
    const { account } = await load();
    answers({});
    expect(await account()).toEqual({ source: "none", login: null, name: null, avatarUrl: null });
  });

  it("asks again soon while not signed in, but not on every call", async () => {
    const { account } = await load();
    answers({ git: "Mona Lisa" });
    await account();
    await account();
    expect(runCmd.mock.calls.filter(([cmd]) => cmd === "gh")).toHaveLength(1);
    answers({ gh: { login: "octocat", avatar_url: "https://avatars.githubusercontent.com/u/1" } });
    expect(await account({ fresh: true })).toMatchObject({ source: "github", login: "octocat" });
  });
});

describe("safeAvatar", () => {
  it("keeps GitHub's avatar host over https", async () => {
    const { safeAvatar } = await load();
    expect(safeAvatar("https://avatars.githubusercontent.com/u/1?v=4")).toBe("https://avatars.githubusercontent.com/u/1?v=4");
  });

  it.each(["http://avatars.githubusercontent.com/u/1", "https://evil.example/u/1", "https://avatars.githubusercontent.com.evil.example/x", "javascript:alert(1)", "", 42, null])(
    "drops %j",
    async (url) => {
      const { safeAvatar } = await load();
      expect(safeAvatar(url)).toBeNull();
    }
  );
});
