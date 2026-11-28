import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ageShort, dayBucket, olderThan, plural, timeAgo } from "./format";

const NOW = new Date("2026-11-09T12:00:00Z");
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString();
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("timeAgo", () => {
  it.each([
    [30_000, "just now"],
    [MIN, "1m ago"],
    [59 * MIN, "59m ago"],
    [HOUR, "1h ago"],
    [23 * HOUR, "23h ago"],
    [DAY, "1d ago"],
    [29 * DAY, "29d ago"],
    [30 * DAY, "1mo ago"],
    [400 * DAY, "13mo ago"],
  ])("%i ms → %s", (ms, label) => {
    expect(timeAgo(ago(ms))).toBe(label);
  });
});

describe("ageShort", () => {
  it.each([
    [0, "now"],
    [5 * MIN, "5m"],
    [3 * HOUR, "3h"],
    [4 * DAY, "4d"],
    [60 * DAY, "2mo"],
    [719 * DAY, "23mo"],
    [720 * DAY, "2y"],
  ])("%i ms → %s", (ms, label) => {
    expect(ageShort(ago(ms))).toBe(label);
  });
});

describe("plural", () => {
  it("adds an s except for one", () => {
    expect(plural(0, "file")).toBe("0 files");
    expect(plural(1, "file")).toBe("1 file");
    expect(plural(2, "file")).toBe("2 files");
  });
});

describe("dayBucket", () => {
  // Local times, so the groups don't depend on the machine's time zone.
  const now = new Date(2026, 10, 11, 15, 0).getTime();
  const at = (day: number, hour: number) => new Date(2026, 10, day, hour, 30).toISOString();

  it.each([
    [at(11, 0), "Today"],
    [at(11, 14), "Today"],
    [at(10, 23), "Yesterday"],
    [at(10, 0), "Yesterday"],
    [at(9, 12), "This week"],
    [at(5, 12), "This week"],
    [at(4, 12), "Earlier"],
    [new Date(2026, 6, 1).toISOString(), "Earlier"],
  ])("%s → %s", (date, bucket) => {
    expect(dayBucket(date, now)).toBe(bucket);
  });

  it("counts a time slightly in the future as today", () => {
    expect(dayBucket(at(11, 16), now)).toBe("Today");
  });
});

describe("olderThan", () => {
  it("is true for a missing time or one older than the limit", () => {
    expect(olderThan(null, HOUR)).toBe(true);
    expect(olderThan(undefined, HOUR)).toBe(true);
    expect(olderThan(ago(2 * HOUR), HOUR)).toBe(true);
    expect(olderThan(ago(30 * MIN), HOUR)).toBe(false);
  });
});
