/**
 * Whether a version satisfies a package.json `engines` range, for the ranges
 * people write for Node: ">=22.12", "^20.19.0 || >=22.12.0", "22.x", "~22.12",
 * "20 - 22", "*". Null when the range can't be read (a tag like "lts", say),
 * so the caller says so instead of guessing. Prerelease tags are ignored, as
 * Node releases don't have them.
 */

type Version = [number, number, number];
type Op = ">=" | ">" | "<" | "<=";
type Comparator = { op: Op; v: Version };

/** "22", "22.12", "v22.12.0", "22.x": the numbers given, stopping at the first wildcard. Null if it isn't a version. */
function partial(text: string): number[] | null {
  const parts = text.replace(/^v/i, "").replace(/-.*$/, "").split(".");
  if (parts.length > 3) return null;
  const nums: number[] = [];
  for (const part of parts) {
    if (/^[xX*]$/.test(part)) break;
    if (!/^(0|[1-9]\d*)$/.test(part)) return null;
    nums.push(Number(part));
  }
  // "22.x.1" isn't a range anyone means.
  return nums.length < parts.length && parts.slice(nums.length).some((p) => !/^[xX*]$/.test(p)) ? null : nums;
}

const fill = (n: number[]): Version => [n[0] ?? 0, n[1] ?? 0, n[2] ?? 0];

/** The version just past everything `n` covers: 22 → 23.0.0, 22.12 → 22.13.0. */
function next(n: number[]): Version {
  if (n.length === 1) return [n[0] + 1, 0, 0];
  if (n.length === 2) return [n[0], n[1] + 1, 0];
  return [n[0], n[1], n[2] + 1];
}

/** One comparator ("^22.12", ">=20", "22.x") as plain >= / > / < / <= bounds, or null if it can't be read. */
function bounds(token: string): Comparator[] | null {
  const match = token.match(/^(>=|<=|>|<|=|\^|~>?)?(.*)$/);
  if (!match) return null;
  const op = match[1] ?? "";
  const n = partial(match[2]);
  if (!n) return null;
  if (n.length === 0) return op === ">" || op === "<" ? [{ op: "<", v: [0, 0, 0] }] : [];
  switch (op) {
    case "":
    case "=":
      return n.length === 3 ? [{ op: ">=", v: fill(n) }, { op: "<=", v: fill(n) }] : [{ op: ">=", v: fill(n) }, { op: "<", v: next(n) }];
    case ">=":
      return [{ op: ">=", v: fill(n) }];
    case ">":
      return n.length === 3 ? [{ op: ">", v: fill(n) }] : [{ op: ">=", v: next(n) }];
    case "<":
      return [{ op: "<", v: fill(n) }];
    case "<=":
      return n.length === 3 ? [{ op: "<=", v: fill(n) }] : [{ op: "<", v: next(n) }];
    case "~":
    case "~>":
      return [{ op: ">=", v: fill(n) }, { op: "<", v: next(n.slice(0, 2)) }];
    case "^": {
      // Up to the next change in the first non-zero part.
      const upTo = n[0] > 0 || n.length === 1 ? [n[0]] : n[1] > 0 || n.length === 2 ? n.slice(0, 2) : n;
      return [{ op: ">=", v: fill(n) }, { op: "<", v: next(upTo) }];
    }
  }
  return null;
}

/** "20 - 22": from the first, through all of the second. */
function hyphen(from: string, to: string): Comparator[] | null {
  const a = partial(from);
  const b = partial(to);
  if (!a || !b) return null;
  const lower: Comparator[] = a.length ? [{ op: ">=", v: fill(a) }] : [];
  const upper: Comparator[] = b.length === 0 ? [] : b.length === 3 ? [{ op: "<=", v: fill(b) }] : [{ op: "<", v: next(b) }];
  return [...lower, ...upper];
}

function compare(a: Version, b: Version): number {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

function holds(v: Version, { op, v: bound }: Comparator): boolean {
  const c = compare(v, bound);
  return op === ">=" ? c >= 0 : op === ">" ? c > 0 : op === "<" ? c < 0 : c <= 0;
}

export function satisfies(version: string, range: string): boolean | null {
  const v = partial(version.trim());
  if (!v || v.length !== 3) return null;
  const alternatives = range.trim().split("||");
  let any = false;
  for (const alt of alternatives) {
    const text = alt.trim();
    let comparators: Comparator[] | null;
    const span = text.match(/^(\S+)\s+-\s+(\S+)$/);
    if (span) comparators = hyphen(span[1], span[2]);
    else {
      // ">= 22" means ">=22".
      const tokens = text.replace(/(>=|<=|>|<|=|\^|~>?)\s+/g, "$1").split(/\s+/).filter(Boolean);
      comparators = [];
      for (const token of tokens) {
        const b = bounds(token);
        if (!b) return null;
        comparators.push(...b);
      }
    }
    if (!comparators) return null;
    if (comparators.every((c) => holds(fill(v), c))) any = true;
  }
  return any;
}
