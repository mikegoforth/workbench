import { describe, expect, it } from "vitest";
import { windowPlacement, type Rect } from "./windowState";

const sizes = { width: 1440, height: 920, minWidth: 820, minHeight: 560 };
// A laptop (primary, under a 25 px menu bar) with a bigger screen to its right.
const laptop: Rect = { x: 0, y: 25, width: 1512, height: 920 };
const monitor: Rect = { x: 1512, y: 0, width: 2560, height: 1415 };
const screens = [laptop, monitor];
const saved = (bounds: Rect, maximized = false) => ({ bounds, maximized });

describe("windowPlacement", () => {
  it("opens where the window last was", () => {
    expect(windowPlacement(saved({ x: 1700, y: 120, width: 1600, height: 1000 }), screens, sizes)).toEqual({
      x: 1700,
      y: 120,
      width: 1600,
      height: 1000,
      maximized: false,
    });
  });

  it("remembers that it was maximized", () => {
    expect(windowPlacement(saved({ x: 100, y: 100, width: 1200, height: 800 }, true), screens, sizes)).toMatchObject({ maximized: true });
  });

  it("keeps a window that hangs off the edge, as long as its top can still be grabbed", () => {
    expect(windowPlacement(saved({ x: -600, y: 200, width: 1200, height: 800 }), screens, sizes)).toMatchObject({ x: -600, y: 200 });
  });

  it("centers the window when its screen is gone, keeping a size that fits", () => {
    expect(windowPlacement(saved({ x: 4200, y: 100, width: 1400, height: 900 }), screens, sizes)).toEqual({
      width: 1400,
      height: 900,
      maximized: false,
    });
  });

  it("centers it when its top is above the screen, where it couldn't be dragged", () => {
    expect(windowPlacement(saved({ x: 100, y: -200, width: 1200, height: 800 }), screens, sizes)).not.toHaveProperty("y");
  });

  it("shrinks a window too big for its screen now, and moves it onto it", () => {
    expect(windowPlacement(saved({ x: 200, y: 100, width: 2400, height: 1300 }), [laptop], sizes)).toEqual({
      x: 0,
      y: 25,
      width: 1512,
      height: 920,
      maximized: false,
    });
  });

  it("never goes below the minimum size", () => {
    expect(windowPlacement(saved({ x: 100, y: 100, width: 300, height: 200 }), screens, sizes)).toMatchObject({ width: 820, height: 560 });
  });

  it.each([undefined, null, "nope", {}, { bounds: { x: 1, y: 2, width: "wide", height: 3 } }, { bounds: { x: NaN, y: 0, width: 900, height: 600 } }])(
    "uses the default size, centered, for anything else: %j",
    (junk) => {
      expect(windowPlacement(junk, screens, sizes)).toEqual({ width: 1440, height: 920, maximized: false });
    }
  );

  it("fits the default size to a small screen", () => {
    expect(windowPlacement(undefined, [{ x: 0, y: 0, width: 1280, height: 720 }], sizes)).toEqual({ width: 1280, height: 720, maximized: false });
  });
});
