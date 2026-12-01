/**
 * Where the window opens: the size and place it had when it last closed, if
 * that still makes sense on the screens connected now, else the default size,
 * centered (Electron's default when x and y are left out). Saved in
 * window-state.json beside the data folder by main.ts.
 */

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SavedWindow {
  bounds: Rect;
  maximized: boolean;
}

export interface Placement {
  x?: number;
  y?: number;
  width: number;
  height: number;
  maximized: boolean;
}

export interface WindowSizes {
  width: number;
  height: number;
  minWidth: number;
  minHeight: number;
}

/** How much of the window's top edge must be on a screen to count: enough to grab and drag. */
const GRAB_WIDTH = 120;
const GRAB_HEIGHT = 32;

const isRect = (r: unknown): r is Rect =>
  !!r && typeof r === "object" && (["x", "y", "width", "height"] as const).every((k) => Number.isFinite((r as Rect)[k]));

/** The part of `a` inside `b`, as a width and height (0 when they don't meet). */
function overlap(a: Rect, b: Rect) {
  const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return { width: Math.max(0, width), height: Math.max(0, height) };
}

/**
 * `saved` is whatever was in the file (anything, if it was edited or broken);
 * `screens` are the work areas of the connected displays, primary first.
 */
export function windowPlacement(saved: unknown, screens: Rect[], sizes: WindowSizes): Placement {
  const fallback = { width: sizes.width, height: sizes.height, maximized: false };
  const primary = screens[0];
  const fit = (width: number, height: number, area: Rect | undefined) => ({
    width: Math.round(Math.max(sizes.minWidth, area ? Math.min(width, area.width) : width)),
    height: Math.round(Math.max(sizes.minHeight, area ? Math.min(height, area.height) : height)),
  });
  if (!saved || typeof saved !== "object" || !isRect((saved as SavedWindow).bounds)) {
    return { ...fallback, ...fit(sizes.width, sizes.height, primary) };
  }
  const { bounds } = saved as SavedWindow;
  const maximized = (saved as SavedWindow).maximized === true;

  // The screen holding the most of the window's top edge, if enough of it to grab.
  const top = { x: bounds.x, y: bounds.y, width: bounds.width, height: GRAB_HEIGHT };
  const screen = screens
    .map((area) => ({ area, ...overlap(top, area) }))
    .filter((s) => s.width >= Math.min(GRAB_WIDTH, bounds.width) && s.height >= GRAB_HEIGHT)
    .sort((a, b) => b.width - a.width)[0]?.area;

  // Off every screen (one was unplugged, say): the default place, keeping the size if it fits.
  if (!screen) return { ...fit(bounds.width, bounds.height, primary), maximized };
  const size = fit(bounds.width, bounds.height, screen);
  // Too big for that screen now (a smaller display): shrink it, and move it to fit on it.
  if (size.width < bounds.width || size.height < bounds.height) {
    const clamp = (v: number, lo: number, hi: number) => Math.round(Math.min(Math.max(v, lo), hi));
    return {
      x: clamp(bounds.x, screen.x, screen.x + screen.width - size.width),
      y: clamp(bounds.y, screen.y, screen.y + screen.height - size.height),
      ...size,
      maximized,
    };
  }
  return { x: Math.round(bounds.x), y: Math.round(bounds.y), ...size, maximized };
}
