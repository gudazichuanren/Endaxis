import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { syntheticTeamCards } from '../../../../tests/fixtures/syntheticTeamCards';
import {
  absolute,
  locateCards,
  gearOrigin,
  operatorLevelRect,
  operatorStar,
  readRing,
  readPotential,
  slots,
  traitRect,
  weaponLevelRect,
  weaponStar,
  type Card,
  type Pixels,
} from './cardPixels';
import { readNumber } from './digits';
import templates from './calibratedDigits.json';
import {
  applyScreenshotTeam,
  initialChoice,
  resolveMember,
  setGear,
  unequipped,
  type GearChoice,
  type MemberChoice,
} from './teamBuild';
import type { CardReading } from './recognizeTeam';
import { gameDataRepository as data } from '../../../data/gameDataRepository';
import { createEmptyScenario } from '../../../core/project/createProject';
import { createDefaultOperatorInstance } from '../../../application/editor/loadoutBuildFactory';

describe('result card reader', () => {
  it.each([1920, 2420])('locates four generated cards at width %i', async width => {
    const jpeg = await syntheticTeamCards(width).jpeg().toBuffer();
    const { info, data } = await sharp(jpeg)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const cards = locateCards({ ...info, data });
    expect(cards).toHaveLength(4);
    for (const [index, card] of cards.entries()) {
      expect(Math.abs(card.left - (Math.round(width / 2) + index * 236))).toBeLessThan(3);
    }
  });
  for (const { file, height, operators, weapons, thirdTraits } of [
    {
      file: 'result.webp',
      height: 1341,
      operators: [1, 5, 4, 2],
      weapons: [2, 5, 1, 5],
      thirdTraits: [6, 9, 5, 9],
    },
    {
      file: 'result.webp',
      height: 1080,
      operators: [1, 5, 4, 2],
      weapons: [2, 5, 1, 5],
      thirdTraits: [6, 9, 5, 9],
    },
    {
      file: 'wide-result.jpg',
      height: 1289,
      operators: [5, 2, 1, 1],
      weapons: [5, 0, 0, 0],
      thirdTraits: [9, 4, 4, 4],
    },
  ]) {
    const localSample = resolve('.local/team-screenshot', file);
    it.skipIf(!existsSync(localSample))(
      `reads four cards in local ${file} at height ${height}`,
      async () => {
        const { info, data: rgba } = await sharp(localSample)
          .resize({ height })
          .ensureAlpha()
          .raw()
          .toBuffer({ resolveWithObject: true });
        const image = { ...info, data: rgba };
        const cards = locateCards(image);
        expect(cards).toHaveLength(4);
        for (const [i, card] of cards.entries()) {
          expect(readNumber(image, card, operatorLevelRect, templates)).toBe(90);
          expect(readNumber(image, card, weaponLevelRect, templates)).toBe(90);
          expect(
            [0, 1, 2].map(j => readNumber(image, card, traitRect(j), templates, true)),
          ).toEqual([9, 9, thirdTraits[i]]);
          expect(readPotential(image, card, operatorStar)).toBe(operators[i]);
          expect(readPotential(image, card, weaponStar)).toBe(weapons[i]);
          const accessory1 = file === 'wide-result.jpg' && i === 2 ? 'base' : 'full';
          expect(slots.map(s => readRing(image, card, s))).toEqual([
            'full',
            'full',
            accessory1,
            'full',
          ]);
        }
      },
    );
  }
  it('distinguishes a mixed ring from base, maximum, and an obscured badge', () => {
    const card: Card = { left: 0, top: -990, scale: 1 };
    const image: Pixels = { width: 80, height: 60, data: new Uint8Array(80 * 60 * 4) };
    const o = gearOrigin('armor');
    const [cx, cy] = absolute(card, [o.x + 20, o.y + 17, 1, 1]);
    for (const expected of ['full', 'base', 'partial', 'unknown']) {
      for (let y = 0; y < 60; y++)
        for (let x = 0; x < 80; x++) {
          const radius = Math.hypot(x - cx, y - cy);
          const badge = radius >= 5 && radius <= 11;
          const blue = expected === 'full' || (expected === 'partial' && x < cx);
          image.data.set(
            badge && expected !== 'unknown'
              ? blue
                ? [20, 180, 245, 255]
                : [127, 127, 127, 255]
              : [23, 23, 23, 255],
            4 * (y * 80 + x),
          );
        }
      expect(readRing(image, card, 'armor')).toBe(expected);
    }
    expect(locateCards(image)).toEqual([]);
  });
});
describe('team build import', () => {
  const scenario = createEmptyScenario('team-import', 'Team');
  const operator = data.getOperators()[0]!;
  const emptySlot = (): GearChoice => ({ slug: unequipped, ring: 'unknown', levels: [] });
  const choice: MemberChoice = {
    operator: operator.slug,
    level: 90,
    potential: 1,
    weapon: unequipped,
    weaponLevel: null,
    weaponPotential: null,
    traits: [],
    tuned: true,
    promoted: true,
    gears: {
      armor: emptySlot(),
      gloves: emptySlot(),
      accessory1: emptySlot(),
      accessory2: emptySlot(),
    },
  };
  it('requires an explicit node for an intermediate level and explicit levels on mixed gear', () => {
    const g = data.getGears().find(g => g.traits.some(t => t.levelCount > 1))!;
    const gear: GearChoice = { slug: null, levels: [], ring: 'partial' };
    setGear(gear, g.slug, g);
    expect(gear.levels).toContain(null);
    const missing = { selected: null, candidates: [] };
    const partial = { art: missing, ring: 'partial' as const, crop: '', incompleteCatalog: false };
    const reading: CardReading = {
      operator: { selected: operator.slug, candidates: [operator.slug] },
      weapon: missing,
      operatorPotential: 1,
      weaponPotential: null,
      portrait: '',
      weaponCrop: '',
      operatorLevel: 75,
      weaponLevel: null,
      traits: [],
      gears: { armor: partial, gloves: partial, accessory1: partial, accessory2: partial },
    };
    expect(initialChoice(reading, null, data).level).toBeNull();
    expect(resolveMember({ ...choice, level: null }, null, data)).toBeNull();
    gear.ring = 'full';
    setGear(gear, g.slug, g);
    expect(gear.levels).toEqual(g.traits.map(t => t.levelCount - 1));
  });
  it('keeps matching tracks and rejects an incomplete fourth member atomically', () => {
    const track = {
      id: 'original',
      operator: { ...createDefaultOperatorInstance(operator), trustLevel: 1 },
      weapon: null,
      gears: { armor: null, gloves: null, accessory1: null, accessory2: null },
      skillCasts: [
        {
          id: 'existing-cast',
          source: { kind: 'operatorSkill' as const, skillGroupKey: 'skill', skillKey: 'skill' },
          placement: { startFrame: 30 },
        },
      ],
      initialState: { ultimateEnergy: 1 },
    };
    const initial: typeof scenario = {
      ...scenario,
      tracks: [track, null, null, null],
      markers: [
        {
          id: 'item',
          kind: 'consumableUse',
          consumableId: 'item',
          frame: 1,
          owner: { scope: 'operator', trackId: track.id },
        },
        {
          id: 'hit',
          kind: 'operatorHit',
          frame: 2,
          owner: { scope: 'operator', trackId: track.id },
        },
      ],
    };
    let next = 0;
    const result = applyScreenshotTeam(initial, Array(4).fill(choice), data, () => String(++next));
    expect(result.tracks[0]?.id).toBe('original');
    expect(result.tracks[0]?.operator?.trustLevel).toBe(1);
    expect(result.tracks[0]?.skillCasts).toEqual(track.skillCasts);
    expect(result.markers).toEqual(initial.markers);
    const other = data.getOperators().find(o => o.slug !== operator.slug)!;
    const replaced = applyScreenshotTeam(
      initial,
      [{ ...choice, operator: other.slug }, choice, choice, choice],
      data,
      () => String(++next),
    );
    expect(replaced.tracks[0]?.initialState).toEqual({ ultimateEnergy: 0 });
    expect(replaced.markers).toEqual([
      { ...initial.markers[1], owner: { scope: 'operator', trackId: replaced.tracks[0]!.id } },
    ]);
    expect(initial.markers).toHaveLength(2);
    expect(() =>
      applyScreenshotTeam(
        initial,
        [choice, choice, choice, { ...choice, potential: null }],
        data,
        () => String(++next),
      ),
    ).toThrow();
    expect(initial.tracks[1]).toBeNull();
  });
});
