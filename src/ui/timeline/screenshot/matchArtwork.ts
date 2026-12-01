import { pixel, type Card, type Pixels, type Rect } from './cardPixels';
export type ArtKind = 'operator' | 'weapon' | 'gear';
export interface Artwork {
  slug: string;
  image: Pixels;
}
interface Sample {
  x: number;
  y: number;
  r: number;
  g: number;
  b: number;
}
export interface ArtMatch {
  selected: string | null;
  candidates: string[];
}
const settings = {
  operator: {
    rect: [15, 235, 224, 398],
    sizes: [510, 630, 770, 930, 1100],
    cx: 126,
    cy: 428,
    dx: 48,
    dy: 41,
    steps: 4,
  },
  weapon: {
    rect: [33, 812, 145, 118],
    sizes: [176, 203, 230, 262],
    cx: 95,
    cy: 866,
    dx: 9,
    dy: 12,
    steps: 1,
  },
  gear: {
    rect: [36, -14, 70, 77],
    sizes: [76, 86, 96, 106],
    cx: 72,
    cy: 21,
    dx: 5,
    dy: 5,
    steps: 1,
  },
} as const;

function samples(image: Pixels, card: Card, [x, y, w, h]: Rect): Sample[] {
  const result: Sample[] = [];
  for (let row = 0; row < 10; row++)
    for (let col = 0; col < 8; col++) {
      const sx = x + (w * (col + 0.5)) / 8,
        sy = y + (h * (row + 0.5)) / 10;
      let r = 0,
        g = 0,
        b = 0;
      for (const ox of [-0.2, 0.2])
        for (const oy of [-0.2, 0.2]) {
          const p = pixel(
            image,
            card.left + (sx + (ox * w) / 8) * card.scale,
            card.top + (sy + (oy * h) / 10) * card.scale,
          );
          r += image.data[p]!;
          g += image.data[p + 1]!;
          b += image.data[p + 2]!;
        }
      result.push({ x: sx, y: sy, r: r / 4, g: g / 4, b: b / 4 });
    }
  return result;
}
function score(
  points: Sample[],
  icon: Pixels,
  size: number,
  cx: number,
  cy: number,
  kind: ArtKind,
) {
  let error = 0,
    weight = 0;
  const bg: readonly [number, number, number] = kind === 'gear' ? [23, 48, 57] : [32, 32, 32];
  for (const q of points) {
    const u = (q.x - cx) / size + 0.5,
      v = (q.y - cy) / size + 0.5;
    const p = pixel(icon, u * icon.width - 0.5, v * icon.height - 0.5);
    const a = u >= 0 && v >= 0 && u < 1 && v < 1 ? icon.data[p + 3]! / 255 : 0;
    if (kind === 'operator' && a < 0.85) {
      error += 66;
      weight++;
      continue;
    }
    const importance = 0.45 + 0.55 * a;
    const r = icon.data[p]! * a + bg[0] * (1 - a) - q.r;
    const g = icon.data[p + 1]! * a + bg[1] * (1 - a) - q.g;
    const b = icon.data[p + 2]! * a + bg[2] * (1 - a) - q.b;
    error += (importance * (Math.abs(r) + Math.abs(g) + Math.abs(b))) / 3;
    weight += importance;
  }
  return error / weight;
}
export function rankArtwork(
  image: Pixels,
  card: Card,
  kind: ArtKind,
  refs: readonly Artwork[],
  origin = { x: 0, y: 0 },
) {
  const { rect, sizes, cx, cy, dx, dy, steps } = settings[kind];
  const points = samples(image, card, [rect[0] + origin.x, rect[1] + origin.y, rect[2], rect[3]]);
  for (const q of points) {
    q.x -= origin.x;
    q.y -= origin.y;
  }
  const scores = new Map<Pixels, number>();
  return refs
    .map(ref => {
      let best = scores.get(ref.image);
      if (best === undefined) {
        let min = Infinity,
          bx = cx as number,
          by = cy as number,
          bs = sizes[0] as number;
        for (const size of sizes)
          for (let i = -steps; i <= steps; i++)
            for (let j = -steps; j <= steps; j++) {
              const x = cx + i * dx,
                y = cy + j * dy,
                s = score(points, ref.image, size, x, y, kind);
              if (s < min) {
                min = s;
                bx = x;
                by = y;
                bs = size;
              }
            }
        const x0 = bx,
          y0 = by,
          s0 = bs;
        for (const size of [s0 * 0.95, s0, s0 * 1.05])
          for (let i = -1; i <= 1; i++)
            for (let j = -1; j <= 1; j++)
              min = Math.min(
                min,
                score(points, ref.image, size, x0 + (i * dx) / 2, y0 + (j * dy) / 2, kind),
              );
        best = min;
        scores.set(ref.image, best);
      }
      return { slug: ref.slug, score: best };
    })
    .sort((a, b) => a.score - b.score);
}
export function chooseArtwork(ranked: ReturnType<typeof rankArtwork>, kind: ArtKind): ArtMatch {
  const first = ranked[0];
  if (!first) return { selected: null, candidates: [] };
  const gap = kind === 'operator' ? 6 : 4;
  const threshold = kind === 'operator' ? 42 : 30;
  const close = ranked.filter(r => r.score <= first.score + gap);
  return {
    selected: first.score < threshold && close.length === 1 ? first.slug : null,
    candidates: (close.length > 1 ? close : ranked.slice(0, 3)).map(r => r.slug),
  };
}
