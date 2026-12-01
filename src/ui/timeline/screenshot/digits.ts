import { absolute, pixel, rgbAt, type Card, type Pixels, type Rect } from './cardPixels';
export interface Glyph {
  shape: string;
  aspect: number;
}
export interface DigitTemplate extends Glyph {
  digit: number;
}
export function glyphs(image: Pixels, rect: Rect, yellow = false): Glyph[] {
  const [left, top, rw, rh] = rect;
  const w = Math.round(rw),
    h = Math.round(rh);
  const mask = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const p = pixel(image, left + x, top + y);
      const [r, g, b] = rgbAt(image, p);
      mask[y * w + x] = Number(
        yellow
          ? r > 160 && g > 155 && Math.min(r, g) - b > 45
          : Math.min(r, g, b) > 232 && Math.max(r, g, b) - Math.min(r, g, b) < 17,
      );
    }
  const parts: { left: number; glyph: Glyph }[] = [];
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue;
    const queue = [i];
    mask[i] = 0;
    let x0 = w,
      y0 = h,
      x1 = 0,
      y1 = 0;
    for (let j = 0; j < queue.length; j++) {
      const n = queue[j]!,
        x = n % w,
        y = Math.floor(n / w);
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
      for (const k of [x > 0 ? n - 1 : -1, x < w - 1 ? n + 1 : -1, n - w, n + w]) {
        if (mask[k]) {
          mask[k] = 0;
          queue.push(k);
        }
      }
    }
    const dw = x1 - x0 + 1,
      dh = y1 - y0 + 1;
    if (dh / h < 0.54 || dw / dh < 0.12 || dw / dh > 1.3 || queue.length < dw * dh * 0.15) continue;
    const component = new Uint8Array(w * h);
    for (const k of queue) component[k] = 1;
    let shape = '';
    for (let y = 0; y < 16; y++)
      for (let x = 0; x < 12; x++) {
        shape +=
          component[
            (y0 + Math.floor(((y + 0.5) * dh) / 16)) * w + x0 + Math.floor(((x + 0.5) * dw) / 12)
          ];
      }
    parts.push({ left: x0, glyph: { shape, aspect: dw / dh } });
  }
  return parts.sort((a, b) => a.left - b.left).map(p => p.glyph);
}
export function readNumber(
  image: Pixels,
  card: Card,
  rect: Rect,
  templates: readonly DigitTemplate[],
  yellow = false,
): number | null {
  const shapes = glyphs(image, absolute(card, rect), yellow);
  if (!shapes.length || shapes.length > (yellow ? 1 : 2)) return null;
  let value = 0;
  for (const glyph of shapes) {
    const scores = Array<number>(10).fill(Infinity);
    for (const ref of templates) {
      let mismatches = 0;
      for (let j = 0; j < glyph.shape.length; j++)
        if (glyph.shape[j] !== ref.shape[j]) mismatches++;
      const d =
        mismatches / glyph.shape.length + 0.12 * Math.abs(Math.log(glyph.aspect / ref.aspect));
      scores[ref.digit] = Math.min(scores[ref.digit]!, d);
    }
    const [first, second] = scores
      .map((score, digit) => ({ score, digit }))
      .sort((a, b) => a.score - b.score);
    if (!first || !second || first.score > 0.25 || second.score - first.score < 0.032) return null;
    value = value * 10 + first.digit;
  }
  return value >= 1 && value <= (yellow ? 9 : 90) ? value : null;
}
