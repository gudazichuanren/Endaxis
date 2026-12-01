import type { GameDataBrowser } from '../../../core/game-data/gameDataRepository';
import { resolveImage } from '../../imageResources';
import { getOperatorAvatarPath } from '../../gameAssetPaths';
import {
  absolute,
  locateCards,
  gearOrigin,
  operatorLevelRect,
  weaponLevelRect,
  operatorStar,
  weaponStar,
  readPotential,
  readRing,
  slots,
  traitRect,
  type Slot,
  type Card,
  type Rect,
  type Ring,
} from './cardPixels';
import { chooseArtwork, rankArtwork, type ArtMatch, type Artwork } from './matchArtwork';
import { readNumber, glyphs, type DigitTemplate } from './digits';
import calibratedDigits from './calibratedDigits.json';
// Result portraits can use different framing and artwork from the square roster avatars.
const resultPortraits = import.meta.glob<string>('./*-result.webp', {
  eager: true,
  import: 'default',
});

export interface GearReading {
  art: ArtMatch;
  incompleteCatalog: boolean;
  ring: Ring;
  crop: string;
}
export interface CardReading {
  operator: ArtMatch;
  weapon: ArtMatch;
  operatorLevel: number | null;
  weaponLevel: number | null;
  operatorPotential: number | null;
  weaponPotential: number | null;
  traits: (number | null)[];
  gears: Record<Slot, GearReading>;
  portrait: string;
  weaponCrop: string;
}

function canvas(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas 2D unavailable');
  return ctx;
}

function digitTemplates(): DigitTemplate[] {
  const result = [...calibratedDigits];
  const ctx = canvas(64, 64);
  for (const weight of [400, 600])
    for (let digit = 0; digit < 10; digit++) {
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, 64, 64);
      ctx.fillStyle = '#fff';
      ctx.font = weight + ' 58px Arial, sans-serif';
      ctx.fillText(String(digit), 5, 54);
      for (const glyph of glyphs(ctx.getImageData(0, 0, 64, 64), [0, 0, 64, 64]))
        result.push({ digit, ...glyph });
    }
  return result;
}
async function loadImage(url: string, signal: AbortSignal) {
  const img = new Image();
  img.src = url;
  await img.decode();
  signal.throwIfAborted();
  return img;
}
interface Reference {
  slug: string;
  url: string | undefined;
  group: string;
}
// Sample the same area on every browser. Canvas high-quality minification varies by engine.
const referenceSize = 48;
const referenceSamples = 4;
const samplingWidth = referenceSize * referenceSamples;
function referencePixels(ctx: CanvasRenderingContext2D, img: HTMLImageElement): ImageData {
  const size = referenceSize;
  const samples = referenceSamples;
  const width = samplingWidth;
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, width, width);
  ctx.drawImage(img, 0, 0, width, width);
  const source = ctx.getImageData(0, 0, width, width).data;
  const result = new ImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0,
        g = 0,
        b = 0,
        alpha = 0;
      for (let dy = 0; dy < samples; dy++) {
        let p = ((y * samples + dy) * width + x * samples) * 4;
        for (let dx = 0; dx < samples; dx++, p += 4) {
          const a = source[p + 3]!;
          r += source[p]! * a;
          g += source[p + 1]! * a;
          b += source[p + 2]! * a;
          alpha += a;
        }
      }
      if (!alpha) continue;
      const p = (y * size + x) * 4;
      result.data[p] = r / alpha;
      result.data[p + 1] = g / alpha;
      result.data[p + 2] = b / alpha;
      result.data[p + 3] = alpha / (samples * samples);
    }
  }
  return result;
}
async function loadArtwork(refs: Reference[], signal: AbortSignal) {
  const result: (Artwork & { group: string })[] = [];
  const groups = new Map<string, Reference[]>();
  for (const ref of refs)
    if (ref.url) {
      const existing = groups.get(ref.url);
      if (existing) existing.push(ref);
      else groups.set(ref.url, [ref]);
    }
  const queue = [...groups];
  let next = 0;
  await Promise.all(
    Array.from({ length: 8 }, async () => {
      const ctx = canvas(samplingWidth, samplingWidth);
      while (next < queue.length) {
        signal.throwIfAborted();
        const [url, entries] = queue[next++]!;
        let img: HTMLImageElement;
        try {
          img = await loadImage(url, signal);
        } catch {
          signal.throwIfAborted();
          continue;
        }
        const image = referencePixels(ctx, img);
        for (const { slug, group } of entries) result.push({ slug, group, image });
      }
    }),
  );
  return result;
}
function crop(ctx: CanvasRenderingContext2D, card: Card, rect: Rect, maxWidth: number) {
  const [x, y, w, h] = absolute(card, rect);
  const scale = Math.min(1, maxWidth / w);
  const out = canvas(Math.round(w * scale), Math.round(h * scale));
  out.drawImage(ctx.canvas, x, y, w, h, 0, 0, out.canvas.width, out.canvas.height);
  return out.canvas.toDataURL('image/webp', 0.88);
}
export async function recognizeTeam(
  file: File,
  data: GameDataBrowser,
  signal: AbortSignal,
): Promise<CardReading[]> {
  const url = URL.createObjectURL(file);
  let ctx: CanvasRenderingContext2D;
  try {
    const img = await loadImage(url, signal);
    const scale = Math.min(1, 1600 / img.naturalHeight, 4096 / img.naturalWidth);
    ctx = canvas(Math.round(img.naturalWidth * scale), Math.round(img.naturalHeight * scale));
    ctx.drawImage(img, 0, 0, ctx.canvas.width, ctx.canvas.height);
  } finally {
    URL.revokeObjectURL(url);
  }
  const image = ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height);
  const cards = locateCards(image);
  if (cards.length !== 4) return [];
  const operatorDefs = data.getOperators();
  const refs = operatorDefs.map(op => {
    const slug = op.assetSlug ?? op.slug;
    return {
      slug: op.slug,
      url: /^[a-zA-Z0-9_-]+$/.test(slug) ? getOperatorAvatarPath(slug) : undefined,
      group: 'operator',
    };
  });
  for (const op of operatorDefs) {
    const url = resultPortraits['./' + (op.assetSlug ?? op.slug) + '-result.webp'];
    if (url) refs.push({ slug: op.slug, url, group: 'operator' });
  }
  const gearDefs = data.getGears();
  const icons = await loadArtwork(
    [
      ...refs,
      ...data
        .getWeapons()
        .map(w => ({ slug: w.slug, group: 'weapon/' + w.weaponType, url: resolveImage(w.icon) })),
      ...gearDefs.map(g => ({ slug: g.slug, group: g.slotType, url: resolveImage(g.icon) })),
    ],
    signal,
  );
  const loadedGear = new Set(
    icons.filter(i => ['armor', 'gloves', 'accessory'].includes(i.group)).map(i => i.slug),
  );
  const incompleteSlots = new Set(
    gearDefs.filter(g => !loadedGear.has(g.slug)).map(g => g.slotType),
  );
  const templates = digitTemplates();
  const rows: CardReading[] = [];
  for (const card of cards) {
    await new Promise(resolve => setTimeout(resolve, 0));
    signal.throwIfAborted();
    const ranked = rankArtwork(
      image,
      card,
      'operator',
      icons.filter(i => i.group === 'operator'),
    );
    const seen = new Set<string>();
    const operator = chooseArtwork(
      ranked.filter(r => !seen.has(r.slug) && seen.add(r.slug)),
      'operator',
    );
    const op = operatorDefs.find(o => o.slug === operator.selected);
    const weapon = chooseArtwork(
      rankArtwork(
        image,
        card,
        'weapon',
        icons.filter(i =>
          op ? i.group === 'weapon/' + op.weaponType : i.group.startsWith('weapon/'),
        ),
      ),
      'weapon',
    );
    const gears = {} as Record<Slot, GearReading>;
    for (const slot of slots) {
      const origin = gearOrigin(slot);
      const group = slot === 'armor' || slot === 'gloves' ? slot : 'accessory';
      const incompleteCatalog = incompleteSlots.has(group);
      const art = incompleteCatalog
        ? { selected: null, candidates: [] }
        : chooseArtwork(
            rankArtwork(
              image,
              card,
              'gear',
              icons.filter(i => i.group === group),
              origin,
            ),
            'gear',
          );
      gears[slot] = {
        art,
        incompleteCatalog,
        ring: readRing(image, card, slot),
        crop: crop(ctx, card, [origin.x - 2, origin.y - 18, 111, 85], 111),
      };
    }
    rows.push({
      operator,
      weapon,
      gears,
      operatorLevel: readNumber(image, card, operatorLevelRect, templates),
      weaponLevel: readNumber(image, card, weaponLevelRect, templates),
      operatorPotential: readPotential(image, card, operatorStar),
      weaponPotential: readPotential(image, card, weaponStar),
      traits: [0, 1, 2].map(i => readNumber(image, card, traitRect(i), templates, true)),
      portrait: crop(ctx, card, [0, 83, 251, 681], 163),
      weaponCrop: crop(ctx, card, [-25, 788, 276, 163], 250),
    });
  }
  return rows;
}
