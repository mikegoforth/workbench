import { describe, expect, it } from "vitest";
import { satisfies } from "./versionRange";

describe("satisfies", () => {
  it.each([
    // Lower bounds, as most engines fields are written.
    ["22.12.0", ">=22.12", true],
    ["22.11.9", ">=22.12", false],
    ["24.1.0", ">=22.12.0", true],
    ["22.12.0", ">= 22.12.0", true],
    ["23.0.0", ">22", true],
    ["22.99.0", ">22", false],
    ["22.13.0", ">22.12", true],
    ["22.12.5", ">22.12", false],
    // Upper bounds.
    ["21.9.0", "<22", true],
    ["22.0.0", "<22", false],
    ["22.99.1", "<=22", true],
    ["23.0.0", "<=22", false],
    ["22.12.0", "<=22.12.0", true],
    // Caret and tilde.
    ["22.15.0", "^22.12.0", true],
    ["23.0.0", "^22.12.0", false],
    ["22.11.0", "^22.12.0", false],
    ["0.12.3", "^0.12.1", true],
    ["0.13.0", "^0.12.1", false],
    ["0.0.4", "^0.0.3", false],
    ["22.12.9", "~22.12.0", true],
    ["22.13.0", "~22.12.0", false],
    ["22.5.0", "~22", true],
    // X-ranges and bare versions.
    ["22.3.1", "22", true],
    ["22.3.1", "22.x", true],
    ["23.0.0", "22.x", false],
    ["22.12.4", "22.12", true],
    ["22.12.0", "22.12.0", true],
    ["22.12.1", "=22.12.0", false],
    ["20.0.0", "*", true],
    ["20.0.0", "", true],
    // Alternatives, AND-ed comparators and hyphen ranges.
    ["20.19.4", "^20.19.0 || >=22.12.0", true],
    ["22.11.0", "^20.19.0 || >=22.12.0", false],
    ["22.12.0", "^20.19.0 || >=22.12.0", true],
    ["21.0.0", ">=20 <22", true],
    ["22.0.0", ">=20 <22", false],
    ["22.9.0", "20 - 22", true],
    ["23.0.0", "20 - 22", false],
    ["22.12.1", "20 - 22.12.0", false],
    ["v22.12.0", ">=22.12", true],
  ])("%s in %j: %s", (version, range, expected) => {
    expect(satisfies(version, range)).toBe(expected);
  });

  it.each(["lts", "latest", "node >= 22", ">=22.x.1", "22.12.0.1", ">=abc"])("can't read %j", (range) => {
    expect(satisfies("22.12.0", range)).toBeNull();
  });

  it("needs a full version to check", () => {
    expect(satisfies("22", ">=20")).toBeNull();
  });
});
