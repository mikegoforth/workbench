import { describe, expect, it } from "vitest";
import type { Item } from "./model";
import { byAuthor, CHIPS, matchesQuery, queryRows } from "./projectQuery";

const item = (name: string, authors: { name: string; email: string; me?: boolean }[]) =>
  ({
    project: { name, path: `/p/${name}`, isGitRepo: true, authors: authors.map((a) => ({ commits: 1, ...a })) },
    state: { reasons: [], parked: false },
    status: { label: "Clean", rank: 3 },
  }) as unknown as Item;

const mine = item("mine", [{ name: "Me", email: "me@x.io", me: true }, { name: "Ana", email: "ana@x.io" }]);
const theirs = item("theirs", [{ name: "Ana", email: "ANA@x.io" }]);
const nobody = item("nobody", []);

describe("authors on the Projects page", () => {
  it("Mine keeps projects you committed to", () => {
    const chip = CHIPS.find((c) => c.id === "mine")!;
    expect([mine, theirs, nobody].filter(chip.test).map((i) => i.project.name)).toEqual(["mine"]);
  });

  it("the Author filter matches by email, whatever its case", () => {
    expect([mine, theirs, nobody].filter((i) => byAuthor(i, "ana@x.io")).map((i) => i.project.name)).toEqual(["mine", "theirs"]);
    expect([mine, theirs, nobody].filter((i) => byAuthor(i, null))).toHaveLength(3);
  });

  it("search finds an author's name or email", () => {
    expect(matchesQuery(theirs, "ana")).toBe(true);
    expect(matchesQuery(mine, "me@x")).toBe(true);
    expect(matchesQuery(nobody, "ana")).toBe(false);
  });

  it("queryRows applies the author with the rest", () => {
    const rows = queryRows([mine, theirs, nobody], false, "", new Set(), { key: "name", dir: "asc" }, "me@x.io");
    expect(rows.map((i) => i.project.name)).toEqual(["mine"]);
  });
});
