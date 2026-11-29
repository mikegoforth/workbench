import fs from "fs";
import os from "os";
import path from "path";
import fc from "fast-check";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// paths.ts reads settings from the data folder, which dataDir() caches per
// module instance, so each test imports fresh copies pointed at temp folders.
const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "workbench-paths-")));
const dataDir = path.join(root, "data");
const projects = path.join(root, "projects");
fs.mkdirSync(path.join(projects, "alpha"), { recursive: true });
fs.mkdirSync(path.join(projects, ".hidden"));
fs.writeFileSync(path.join(projects, "notes.txt"), "");

async function load() {
  vi.resetModules();
  return import("./paths");
}

const realPlatform = process.platform;
const setPlatform = (p: NodeJS.Platform) => Object.defineProperty(process, "platform", { value: p, configurable: true });

beforeEach(() => {
  vi.stubEnv("WORKBENCH_DATA_DIR", dataDir);
  vi.stubEnv("WORKBENCH_PROJECTS_DIR", projects);
  fs.rmSync(dataDir, { recursive: true, force: true });
});

afterEach(() => {
  setPlatform(realPlatform);
});

afterAll(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe("expandHome and tildify", () => {
  it("expands ~ and ~/x", async () => {
    const { expandHome } = await load();
    expect(expandHome("~")).toBe(os.homedir());
    expect(expandHome("~/code")).toBe(path.join(os.homedir(), "code"));
    expect(expandHome("~other/code")).toBe("~other/code");
    expect(expandHome("/abs")).toBe("/abs");
  });

  it("shortens paths in the home folder", async () => {
    const { tildify } = await load();
    expect(tildify(os.homedir())).toBe("~");
    expect(tildify(path.join(os.homedir(), "code"))).toBe(path.join("~", "code"));
    // Same prefix, different folder: /Users/me-old is not under /Users/me.
    expect(tildify(os.homedir() + "-old")).toBe(os.homedir() + "-old");
  });

  it("matches the home folder case-sensitively off Windows", async () => {
    setPlatform("linux");
    const { tildify } = await load();
    const upper = os.homedir().toUpperCase();
    if (upper !== os.homedir()) expect(tildify(path.join(upper, "code"))).toBe(path.join(upper, "code"));
  });

  describe("on Windows", () => {
    beforeEach(() => setPlatform("win32"));

    it("expands ~\\x too", async () => {
      const { expandHome } = await load();
      expect(expandHome("~\\code")).toBe(path.join(os.homedir(), "code"));
      expect(expandHome("~/code")).toBe(path.join(os.homedir(), "code"));
      expect(expandHome("~other\\code")).toBe("~other\\code");
    });

    it("shortens the home folder whatever its case", async () => {
      const { tildify } = await load();
      expect(tildify(os.homedir().toUpperCase())).toBe("~");
      expect(tildify(path.join(os.homedir().toLowerCase(), "code"))).toBe(path.join("~", "code"));
    });
  });
});

describe("projectsDirInfo", () => {
  it("uses the env var when settings don't name a folder", async () => {
    const { projectsDirInfo } = await load();
    expect(projectsDirInfo()).toEqual({ dir: projects, source: "env" });
  });

  it("prefers the folder saved in settings", async () => {
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(path.join(dataDir, "settings.json"), JSON.stringify({ projectsDir: "/saved/projects" }));
    const { projectsDirInfo } = await load();
    expect(projectsDirInfo()).toEqual({ dir: "/saved/projects", source: "settings" });
  });

  it("falls back to ~/Projects", async () => {
    vi.stubEnv("WORKBENCH_PROJECTS_DIR", "  ");
    const { projectsDirInfo, DEFAULT_PROJECTS_DIR } = await load();
    expect(DEFAULT_PROJECTS_DIR).toBe(path.join(os.homedir(), "Projects"));
    expect(projectsDirInfo()).toEqual({ dir: DEFAULT_PROJECTS_DIR, source: "default" });
  });
});

describe("validateProjectsDir", () => {
  it("accepts an existing folder", async () => {
    const { validateProjectsDir } = await load();
    expect(validateProjectsDir(projects)).toEqual({ dir: projects });
    expect(validateProjectsDir(`  ${projects}/alpha/..  `)).toEqual({ dir: projects });
    expect(validateProjectsDir("~")).toEqual({ dir: os.homedir() });
  });

  it.each([
    ["a non-string", 42, "Enter a folder path"],
    ["an empty string", "   ", "Enter a folder path"],
    ["a very long path", "/" + "a".repeat(1024), "Enter a folder path"],
    ["a relative path", "projects", "Use a full path"],
    ["the disk root", "/", "not the whole disk"],
    ["a file", path.join(projects, "notes.txt"), "isn't a folder"],
    ["a missing folder", path.join(root, "missing"), "doesn't exist"],
  ])("refuses %s", async (_label, input, message) => {
    const { validateProjectsDir } = await load();
    const result = validateProjectsDir(input);
    expect(result).toHaveProperty("error");
    expect((result as { error: string }).error).toContain(message);
  });

  it.each([
    ["darwin", "Use a full path, like ~/Projects or /Users/you/code"],
    ["linux", "Use a full path, like ~/Projects or /home/you/code"],
    ["win32", "Use a full path, like ~\\Projects or C:\\Users\\you\\code"],
    ["freebsd", "Use a full path, like ~/Projects or /Users/you/code"],
  ] as const)("gives a %s example of a full path", async (platform, message) => {
    setPlatform(platform);
    const { validateProjectsDir } = await load();
    expect(validateProjectsDir("code")).toEqual({ error: message });
  });
});

describe("resolveProjectDir", () => {
  it("resolves a project folder by name", async () => {
    const { resolveProjectDir } = await load();
    expect(resolveProjectDir("alpha")).toBe(path.join(projects, "alpha"));
  });

  it.each([
    ["a parent path", "../data"],
    ["a nested path", "alpha/sub"],
    ["an absolute path", path.join(projects, "alpha")],
    ["a dot-folder", ".hidden"],
    ["the projects folder itself", "."],
    ["..", ".."],
    ["__proto__", "__proto__"],
    ["a file", "notes.txt"],
    ["a missing folder", "missing"],
    ["an empty name", ""],
    ["a non-string", 7],
    ["null", null],
  ])("refuses %s", async (_label, name) => {
    const { resolveProjectDir } = await load();
    expect(resolveProjectDir(name)).toBeNull();
  });

  describe("on Windows", () => {
    beforeEach(() => setPlatform("win32"));

    it("resolves a project folder by name", async () => {
      const { resolveProjectDir } = await load();
      expect(resolveProjectDir("alpha")).toBe(path.join(projects, "alpha"));
    });

    it.each([
      ["a parent path with a backslash", "..\\data"],
      ["a nested path with a backslash", "alpha\\sub"],
      ["a nested path with a slash", "alpha/sub"],
      ["a drive-relative path", "C:alpha"],
      ["a bare drive", "C:"],
      ["an absolute path", "C:\\Windows"],
      ["a UNC path", "\\\\server\\share"],
      ["an alternate data stream", "alpha:stream"],
      ["a trailing dot", "alpha."],
      ["a trailing space", "alpha "],
      ["a name that would mean the folder itself", " .."],
      ["a device name", "NUL"],
      ["a device name with an extension", "com1.txt"],
      ["a reserved character", "a<b"],
      ["a control character", "a\x01b"],
    ])("refuses %s", async (_label, name) => {
      const { resolveProjectDir } = await load();
      expect(resolveProjectDir(name)).toBeNull();
    });
  });

  // Property-based (fast-check): many generated names, not just the cases
  // above. They're built from separators, dot steps, drive letters, stream
  // colons, Windows device names and the folders set up above, plus arbitrary
  // Unicode (NUL included).
  const name = fc.oneof(
    fc
      .array(
        fc.oneof(
          fc.constantFrom("..", ".", "/", "\\", "C:", ":", " ", "alpha", ".hidden", "notes.txt", "data", "NUL", "com1", "__proto__", "\x00"),
          fc.string({ unit: "binary", maxLength: 4 }),
        ),
        { maxLength: 6 },
      )
      .map((parts) => parts.join("")),
    fc.string({ unit: "binary" }),
  );

  it.each([
    ["this system", realPlatform],
    ["Windows", "win32"],
  ] as const)("only ever resolves to a folder directly inside the projects folder (%s)", async (_label, p) => {
    setPlatform(p);
    const { resolveProjectDir } = await load();
    fc.assert(
      fc.property(name, (n) => {
        const dir = resolveProjectDir(n);
        if (dir === null) return;
        expect(path.dirname(dir)).toBe(projects);
        expect(path.basename(dir).startsWith(".")).toBe(false);
        expect(fs.statSync(dir).isDirectory()).toBe(true);
      }),
      { numRuns: 2000 },
    );
  });
});

describe("extra projects folders", () => {
  // A second folder of projects, like a game launcher's extra library folder.
  const library = path.join(root, "library");
  fs.mkdirSync(path.join(library, "beta"), { recursive: true });
  fs.mkdirSync(path.join(library, "alpha")); // Same name as one in the main folder.
  fs.mkdirSync(path.join(library, ".cache"));
  const gone = path.join(root, "gone");
  const saveExtras = (dirs: string[]) => {
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(path.join(dataDir, "settings.json"), JSON.stringify({ hiddenProjects: [], parked: {}, extraProjectDirs: dirs }));
  };

  it("lists the main folder's projects, then the extra folders', a repeated name labelled with its folder", async () => {
    saveExtras([library, gone]);
    const { listProjects, projectRoots } = await load();
    expect(projectRoots()).toEqual([projects, library, gone]);
    const { projects: found, skipped } = listProjects();
    expect(found[0]).toMatchObject({ name: "alpha", dir: path.join(projects, "alpha") });
    expect(found.slice(1).map((p) => [p.name, p.dir])).toEqual(
      expect.arrayContaining([
        // A second "alpha": the main folder's keeps the plain name (and its notes); this one says where it is.
        ["alpha (library)", path.join(library, "alpha")],
        ["beta", path.join(library, "beta")],
      ])
    );
    expect(found).toHaveLength(3);
    expect(skipped).toEqual([]);
  });

  it("resolves names in extra folders, a repeated one by its labelled name", async () => {
    saveExtras([library]);
    const { resolveProjectDir } = await load();
    expect(resolveProjectDir("beta")).toBe(path.join(library, "beta"));
    expect(resolveProjectDir("alpha")).toBe(path.join(projects, "alpha"));
    expect(resolveProjectDir("alpha (library)")).toBe(path.join(library, "alpha"));
    expect(resolveProjectDir("beta (library)")).toBeNull();
    // Still only bare names: nothing reaches past a projects folder.
    expect(resolveProjectDir("../library/beta")).toBeNull();
    expect(resolveProjectDir(path.join(library, "beta"))).toBeNull();
  });

  it("ignores saved entries that aren't absolute paths", async () => {
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(path.join(dataDir, "settings.json"), JSON.stringify({ extraProjectDirs: ["relative/dir", 7, library, library] }));
    const { extraProjectDirs } = await load();
    expect(extraProjectDirs()).toEqual([library]);
  });

  it("accepts a separate existing folder", async () => {
    const { validateExtraProjectsDir } = await load();
    expect(validateExtraProjectsDir(library)).toEqual({ dir: library });
  });

  it.each([
    ["the main folder", () => projects, /already a projects folder/],
    ["a folder inside the main one", () => path.join(projects, "alpha"), /inside .* whose folders are already projects/],
    ["a folder holding the main one", () => root, /holds .* already a projects folder/],
    ["a missing folder", () => gone, /doesn't exist/],
    ["a relative path", () => "library", /full path/],
  ])("refuses %s", async (_label, dir, error) => {
    const { validateExtraProjectsDir } = await load();
    const result = validateExtraProjectsDir(dir());
    expect("error" in result && result.error).toMatch(error);
  });

  it("refuses a folder already added", async () => {
    saveExtras([library]);
    const { validateExtraProjectsDir } = await load();
    expect(validateExtraProjectsDir(library)).toEqual({ error: expect.stringMatching(/already a projects folder/) });
  });

  it("shows a folder relative to the projects folder it's in", async () => {
    saveExtras([library]);
    const { displayDir } = await load();
    expect(displayDir(path.join(library, "beta", "api"))).toBe(path.join("beta", "api"));
    expect(displayDir(path.join(projects, "alpha"))).toBe("alpha");
  });
});

describe("isSelf", () => {
  it("matches only the server's own folder", async () => {
    const { isSelf } = await load();
    expect(isSelf(process.cwd())).toBe(true);
    expect(isSelf(path.join(process.cwd(), "src", ".."))).toBe(true);
    expect(isSelf(path.join(projects, "alpha"))).toBe(false);
  });
});
