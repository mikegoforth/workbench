import { beforeEach, describe, expect, it, vi } from "vitest";
import { cachedRead, clearReads, markStale, storeRead } from "./cleanupCache";

beforeEach(() => clearReads());

const later = (ms: number) => {
  let t = 1_000_000;
  return { now: () => t, advance: (n = ms) => (t += n) };
};

describe("cachedRead", () => {
  it("reads once, then answers from what it kept", async () => {
    const load = vi.fn(async () => "first");
    const clock = later(0);
    expect(await cachedRead("git", load, { now: clock.now })).toEqual({ data: "first", at: clock.now(), refreshing: false });
    expect((await cachedRead("git", load, { now: clock.now })).data).toBe("first");
    expect(load).toHaveBeenCalledTimes(1);
    expect(load).toHaveBeenCalledWith(false);
  });

  it("answers at once when old, and renews in the background", async () => {
    let n = 0;
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const load = vi.fn(async () => {
      n += 1;
      if (n === 2) await gate;
      return `read ${n}`;
    });
    const clock = later(0);
    await cachedRead("docker", load, { now: clock.now });
    clock.advance(61_000);
    const old = await cachedRead("docker", load, { now: clock.now });
    expect(old).toMatchObject({ data: "read 1", refreshing: true });
    expect(load).toHaveBeenLastCalledWith(true);
    // Another reader meanwhile shares the read under way.
    expect(await cachedRead("docker", load, { now: clock.now })).toMatchObject({ data: "read 1", refreshing: true });
    expect(load).toHaveBeenCalledTimes(2);
    release();
    await gate;
    await new Promise((r) => setTimeout(r, 0));
    expect(await cachedRead("docker", load, { now: clock.now })).toMatchObject({ data: "read 2", refreshing: false });
  });

  it("waits for a fresh read when asked, and keeps old answers when a renewal fails", async () => {
    const clock = later(0);
    await cachedRead("disk", async () => "measured", { now: clock.now });
    expect((await cachedRead("disk", async () => "remeasured", { fresh: true, now: clock.now })).data).toBe("remeasured");
    clock.advance(11 * 60_000);
    const failing = vi.fn(async () => {
      throw new Error("du failed");
    });
    expect((await cachedRead("disk", failing, { now: clock.now })).data).toBe("remeasured");
    await new Promise((r) => setTimeout(r, 0));
    expect((await cachedRead("disk", failing, { now: clock.now })).data).toBe("remeasured");
  });

  it("throws when there's nothing kept and the first read fails", async () => {
    await expect(cachedRead("git", async () => Promise.reject(new Error("no git")))).rejects.toThrow("no git");
  });

  it("keeps what a removal read back, and renews marked reads", async () => {
    const clock = later(0);
    const load = vi.fn(async () => "from disk");
    await cachedRead("git", load, { now: clock.now });
    storeRead("git", "after removal", clock.now());
    expect((await cachedRead("git", load, { now: clock.now })).data).toBe("after removal");
    markStale("git");
    expect(await cachedRead("git", load, { now: clock.now })).toMatchObject({ data: "after removal", refreshing: true });
  });
});
