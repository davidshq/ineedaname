/**
 * The toolbar icon: a ribbon, outlined when the page is not saved and filled
 * with a check when it is. Drawn as pixels because workers have no DOM.
 */
type RGB = readonly [number, number, number];

const BLUE: RGB = [35, 64, 181];
const GRAY: RGB = [118, 126, 146];
const WHITE: RGB = [255, 255, 255];
const LINE = 0.09;

function inRibbon(x: number, y: number, inset: number): boolean {
  const half = 0.31 - inset;
  const across = Math.abs(x - 0.5);
  if (across > half || y < 0.05 + inset) return false;
  return y <= 0.95 - inset * 1.3 - 0.25 * (1 - across / 0.31);
}

function distance(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const [dx, dy] = [bx - ax, by - ay];
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

function colorAt(saved: boolean, x: number, y: number): RGB | null {
  if (!inRibbon(x, y, 0)) return null;
  if (!saved) return inRibbon(x, y, LINE) ? null : GRAY;
  const check = Math.min(distance(x, y, 0.35, 0.38, 0.46, 0.5), distance(x, y, 0.46, 0.5, 0.66, 0.25));
  return check <= 0.055 ? WHITE : BLUE;
}

/** RGBA pixels, smoothed by sampling each pixel 16 times. */
export function iconPixels(saved: boolean, size: number): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(size * size * 4);
  const N = 4;
  for (let i = 0; i < size * size; i++) {
    const sum = [0, 0, 0];
    let hits = 0;
    for (let s = 0; s < N * N; s++) {
      const x = ((i % size) + ((s % N) + 0.5) / N) / size;
      const y = (Math.floor(i / size) + (Math.floor(s / N) + 0.5) / N) / size;
      const color = colorAt(saved, x, y);
      if (!color) continue;
      hits++;
      color.forEach((c, n) => (sum[n] = (sum[n] ?? 0) + c));
    }
    if (hits) out.set([...sum.map((c) => c / hits), (hits / (N * N)) * 255], i * 4);
  }
  return out;
}

export const ICON_SIZES = [16, 32, 48] as const;

/** Drawn once for as long as the worker runs, as every open tab needs one of the two after each change. */
const drawn = new Map<boolean, Record<number, ImageData>>();

export function iconImages(saved: boolean): Record<number, ImageData> {
  const images = drawn.get(saved) ?? Object.fromEntries(ICON_SIZES.map((size) => [size, new ImageData(iconPixels(saved, size), size, size)]));
  drawn.set(saved, images);
  return images;
}
