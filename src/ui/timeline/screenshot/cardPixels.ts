/** Rectangles are in the reference card's coordinate system, relative to its left edge. */
export type Rect = readonly [x: number, y: number, width: number, height: number];
export interface Pixels {
  width: number;
  height: number;
  data: Uint8Array | Uint8ClampedArray;
}
export interface Card {
  left: number;
  scale: number;
  top: number;
}
export const slots = ['armor', 'gloves', 'accessory1', 'accessory2'] as const;
export type Slot = (typeof slots)[number];
export const gearOrigin = (slot: Slot) => ({
  x: slot.startsWith('accessory') ? 129 : 14,
  y: slot === 'gloves' || slot === 'accessory2' ? 1092 : 994,
});
export const operatorLevelRect: Rect = [15, 692, 104, 65];
export const weaponLevelRect: Rect = [-17, 900, 52, 34];
export const weaponStar: Rect = [-22, 802, 56, 55];
export const operatorStar: Rect = [168, 95, 72, 72];
export const traitRect = (index: number): Rect => [215, 809 + index * 45.5, 29, 33];

export function pixel(image: Pixels, x: number, y: number) {
  return (
    4 *
    (Math.min(image.height - 1, Math.max(0, Math.round(y))) * image.width +
      Math.min(image.width - 1, Math.max(0, Math.round(x))))
  );
}
export function rgbAt(image: Pixels, offset: number): [number, number, number] {
  return [image.data[offset]!, image.data[offset + 1]!, image.data[offset + 2]!];
}
export function absolute(card: Card, [x, y, w, h]: Rect): Rect {
  return [card.left + x * card.scale, card.top + y * card.scale, w * card.scale, h * card.scale];
}

/** The black strips below the portraits and weapons span exactly one card width.
 * Find both across all four cards, so incidental dark regions don't qualify. */
export function locateCards(image: Pixels): Card[] {
  const { width, height, data } = image;
  if (width < height || height < 450) return [];
  const runs = (y: number) => {
    const spans: { x: number; width: number }[] = [];
    let start = -1;
    for (let x = Math.floor(width * 0.37); x <= width; x++) {
      const p = pixel(image, x, y);
      const dark =
        x < width &&
        Math.abs(data[p]! - 18) <= 4 &&
        Math.abs(data[p + 1]! - 18) <= 4 &&
        Math.abs(data[p + 2]! - 18) <= 4;
      if (dark && start < 0) start = x;
      if (!dark && start >= 0) {
        if (x - start > height * 0.14 && x - start < height * 0.24)
          spans.push({ x: start, width: x - start });
        start = -1;
      }
    }
    return spans;
  };
  for (
    let y = Math.round(height * 0.4);
    y < height * 0.72;
    y += Math.max(1, Math.round(height / 600))
  ) {
    const spans = runs(y);
    for (let i = 0; i + 3 < spans.length; i++) {
      const four = spans.slice(i, i + 4);
      // HUD safe-area margins vary on wide displays. Fit the four card centres
      // instead of assuming the last card is close to the edge of the image.
      const centres = four.map(s => s.x + s.width / 2);
      const pitch = (centres[3]! - centres[0]!) / 3;
      const scale = pitch / (880 / 3);
      if (
        four.some(
          (s, j) =>
            Math.abs(centres[j]! - centres[0]! - pitch * j) > 5 * scale ||
            Math.abs(s.width / scale - 251) > 13,
        )
      )
        continue;
      // The lower edge of the portrait strip meets the projecting weapon panel at y=790.
      const seam = (left: number) => {
        const x = left + 8 * scale;
        for (let v = y + 1; v < y + 52 * scale; v++) {
          const p = pixel(image, x, v);
          if (Math.abs(data[p]! - 18) > 10 || Math.abs(data[p + 1]! - 18) > 10) return v;
        }
        return NaN;
      };
      const edges = four
        .map(s => seam(s.x))
        .filter(Number.isFinite)
        .sort((a, b) => a - b);
      if (edges.length < 3) continue;
      const medianEdge = edges[Math.floor(edges.length / 2)]!;
      if (edges.filter(edge => Math.abs(edge - medianEdge) <= 4 * scale).length < 3) continue;
      const top = medianEdge - 790 * scale;
      if (top + 83 * scale < 0 || top + 1157 * scale > height) continue;
      const lower = runs(Math.round(top + 965 * scale));
      if (
        !four.every(s =>
          lower.some(
            r => Math.abs(r.x - s.x) < 6 * scale && Math.abs(s.width - r.width) < 10 * scale,
          ),
        )
      )
        continue;
      return centres.map(center => ({ left: center - (251 * scale) / 2, top, scale }));
    }
  }
  return [];
}

export type Ring = 'base' | 'full' | 'partial' | 'unknown';
export function readRing(image: Pixels, card: Card, slot: Slot): Ring {
  const { x, y } = gearOrigin(slot);
  let blue = 0,
    gray = 0;
  // JPEG/WebP edges can move the fitted card by a few pixels. Recenter on the
  // dark hole and keep the annulus with the most observed badge pixels.
  for (const dx of [0, -2, 2, -4, 4])
    for (const dy of [0, -2, 2]) {
      const cx = card.left + (x + 20 + dx) * card.scale;
      const cy = card.top + (y + 17 + dy) * card.scale;
      const hole = Math.max(...rgbAt(image, pixel(image, cx, cy)));
      if (hole > 100) continue;
      let foundBlue = 0,
        foundGray = 0;
      for (let i = 0; i < 36; i++) {
        const angle = (2 * Math.PI * i) / 36;
        const radius = 8.3 * card.scale;
        const [r, g, b] = rgbAt(
          image,
          pixel(image, cx + radius * Math.cos(angle), cy + radius * Math.sin(angle)),
        );
        if (b > 110 && g - r > 42 && b - r > 62) foundBlue++;
        else if (
          Math.max(r, g, b) - Math.min(r, g, b) < 24 &&
          r > Math.max(48, hole + 22) &&
          r < 235
        )
          foundGray++;
      }
      if (foundBlue + foundGray > blue + gray) {
        blue = foundBlue;
        gray = foundGray;
      }
    }
  if (blue + gray < 30) return 'unknown';
  if (blue >= 32 && gray <= 1) return 'full';
  if (gray >= 32 && blue <= 1) return 'base';
  if (blue >= 2 && gray >= 2) return 'partial';
  return 'unknown';
}

/** The newest stroke is yellow. Its direction distinguishes the calibrated ranks.
 * A completed star has a pale gold outline around white strokes instead. */
export function readPotential(image: Pixels, card: Card, rect: Rect): number | null {
  const [left, top, w, h] = absolute(card, rect);
  const strokes = [
    [0.35, 0.16],
    [0.18, 0.54],
    [0.47, 0.8],
    [0.71, 0.23],
    [0.76, 0.6],
  ] as const;
  const gaps = [
    [0.15, 0.17],
    [0.22, 0.76],
    [0.87, 0.79],
    [0.81, 0.39],
  ] as const;
  const sample = (x: number, y: number) => rgbAt(image, pixel(image, left + x * w, top + y * h));
  const background = gaps.map(([x, y]) => Math.min(...sample(x, y))).sort((a, b) => a - b);
  const strokeColors = strokes.map(([x, y]) => {
    let brightest: [number, number, number] = [0, 0, 0];
    for (const dx of [-0.035, 0, 0.035])
      for (const dy of [-0.035, 0, 0.035]) {
        const color = sample(x + dx, y + dy);
        if (Math.min(...color) > Math.min(...brightest)) brightest = color;
      }
    return brightest;
  });
  const points: [number, number][] = [];
  let gold = 0;
  for (let y = 1; y < 39; y++)
    for (let x = 1; x < 39; x++) {
      const p = pixel(image, left + (x * w) / 40, top + (y * h) / 40);
      const [r, g, b] = rgbAt(image, p);
      if (r > 195 && g > 155 && Math.min(r, g) - b > 80) points.push([x, y]);
      if (r > 165 && g > 110 && r - b > 42 && g > b + 12) gold++;
    }
  if (points.length >= 18) {
    const mx = points.reduce((s, p) => s + p[0], 0) / points.length;
    const my = points.reduce((s, p) => s + p[1], 0) / points.length;
    let xx = 0,
      yy = 0,
      xy = 0;
    for (const [x, y] of points) {
      xx += (x - mx) ** 2;
      yy += (y - my) ** 2;
      xy += (x - mx) * (y - my);
    }
    const length = Math.hypot(xx - yy, 2 * xy);
    if (length / (xx + yy) > 0.84 && length / points.length > 25) {
      const angle = (Math.atan2(2 * xy, xx - yy) * 90) / Math.PI;
      // A base-rank star has a descending yellow stroke and four unlit grey strokes.
      if (Math.abs(angle - 38) < 10 && mx < 23 && my < 21) {
        const grey = strokeColors.slice(1).filter(color => {
          const low = Math.min(...color),
            high = Math.max(...color);
          return high < 175 && high - low < 28 && low > background[1]! + 18;
        });
        if (grey.length >= 3) return 0;
      }
      for (const [rank, expected] of [
        [1, -36],
        [2, 72],
        [3, 0],
        [4, -72],
      ] as const)
        if (Math.abs(angle - expected) < 10) return rank;
    }
  }
  // Check the five actual white strokes before accepting the full-rank glow.
  if (
    background.filter(value => value < 185).length >= (gold >= 8 ? 2 : 3) &&
    strokeColors.every(color => Math.min(...color) > 223)
  )
    return 5;
  return null;
}
