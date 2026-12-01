import type { ScenarioDocument, TrackIndex, TrackDocument } from '../../../core/project/schema';
import type { GameDataRepository } from '../../../core/game-data/gameDataRepository';
import type { GearDefinition, WeaponDefinition } from '../../../core/game-data/equipmentDefinition';
import {
  createDefaultOperatorInstance,
  createDefaultWeaponInstance,
} from '../../../application/editor/loadoutBuildFactory';
import {
  replaceTrackBuild,
  type OperatorBuildPreset,
} from '../../../application/editor/operatorBuildPreset';
import { setTrackOperator } from '../interaction/timelineDocumentCommands';
import { resolveScenarioBuilds } from '../../../core/compiler/resolveScenarioBuilds';
import { projectOperatorProgressionChange } from '../library/loadoutBuildProgression';
import { getWeaponTraitBounds, type OperatorLevel } from '../../progression';
import { slots, type Slot, type Ring } from './cardPixels';
import type { CardReading } from './recognizeTeam';

export const levels = [1, 20, 40, 60, 80, 90] as const;
export const unequipped = '@none';
export interface GearChoice {
  slug: string | null;
  ring: Ring;
  levels: (number | null)[];
}
export interface MemberChoice {
  operator: string | null;
  level: OperatorLevel | null;
  potential: number | null;
  weapon: string | null;
  weaponLevel: OperatorLevel | null;
  weaponPotential: number | null;
  traits: (number | null)[];
  gears: Record<Slot, GearChoice>;
  promoted: boolean;
  tuned: boolean;
}
export function levelNode(value: number | null): OperatorLevel | null {
  return levels.includes(value as OperatorLevel) ? (value as OperatorLevel) : null;
}
export function setGear(
  choice: GearChoice,
  slug: string | null,
  definition: GearDefinition | null,
) {
  choice.slug = slug;
  choice.levels =
    definition?.traits.map(t =>
      t.levelCount === 1 || choice.ring === 'base'
        ? 0
        : choice.ring === 'full'
          ? t.levelCount - 1
          : null,
    ) ?? [];
}
export function initialChoice(
  r: CardReading,
  track: TrackDocument | null,
  data: GameDataRepository,
): MemberChoice {
  const gears = {} as Record<Slot, GearChoice>;
  for (const s of slots) {
    const { art, ring } = r.gears[s];
    gears[s] = { slug: null, ring, levels: [] };
    setGear(gears[s], art.selected, art.selected ? data.getGear(art.selected) : null);
  }
  const same = track?.operator?.operatorSlug === r.operator.selected;
  return {
    operator: r.operator.selected,
    level: levelNode(r.operatorLevel),
    potential: r.operatorPotential,
    weapon: r.weapon.selected,
    weaponLevel: levelNode(r.weaponLevel),
    weaponPotential: r.weaponPotential,
    traits: [...r.traits],
    gears,
    promoted: same && track?.operator ? track.operator.promoted : true,
    tuned: same && track?.weapon?.weaponSlug === r.weapon.selected ? track!.weapon!.tuned : true,
  };
}
function inRange(n: unknown, min: number, max: number): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n >= min && n <= max;
}
export function traitRange(w: WeaponDefinition, i: number, m: MemberChoice) {
  const trait = w.traits[i]!;
  const key = trait.key;
  if (
    m.weaponLevel === null ||
    !inRange(m.weaponPotential, 0, 5) ||
    (key !== 'skill1' && key !== 'skill2' && key !== 'skill3')
  )
    return { min: 1, max: trait.levelCount };
  const tuned = m.weaponLevel === 90 || (m.weaponLevel !== 1 && m.tuned);
  const bounds = getWeaponTraitBounds(m.weaponLevel, tuned, m.weaponPotential)[key];
  return { min: bounds.min, max: Math.min(bounds.max, trait.levelCount) };
}

/** Build from the current document only after every recognized or manually supplied field is valid. */
export function resolveMember(
  m: MemberChoice,
  track: TrackDocument | null,
  data: GameDataRepository,
): OperatorBuildPreset['build'] | null {
  const op = m.operator ? data.getOperator(m.operator) : null;
  if (!op || !m.level || !levelNode(m.level) || !inRange(m.potential, 0, 5)) return null;
  const same = track?.operator?.operatorSlug === op.slug;
  const base = same ? track!.operator! : createDefaultOperatorInstance(op);
  const operator = {
    ...base,
    ...projectOperatorProgressionChange({ ...base, definition: op }, m.level, m.promoted),
    potential: m.potential,
  };
  let weapon: TrackDocument['weapon'] = null;
  if (m.weapon !== unequipped) {
    const w = m.weapon ? data.getWeapon(m.weapon) : null;
    if (
      !w ||
      w.weaponType !== op.weaponType ||
      !m.weaponLevel ||
      !levelNode(m.weaponLevel) ||
      !inRange(m.weaponPotential, 0, 5)
    )
      return null;
    const values: number[] = [];
    for (let i = 0; i < w.traits.length; i++) {
      const bounds = traitRange(w, i, m),
        n = m.traits[i];
      if (!inRange(n, bounds.min, bounds.max)) return null;
      values.push(n);
    }
    const baseWeapon =
      same && track?.weapon?.weaponSlug === w.slug ? track.weapon : createDefaultWeaponInstance(w);
    weapon = {
      ...baseWeapon,
      level: m.weaponLevel,
      potential: m.weaponPotential,
      tuned: m.weaponLevel === 90 || (m.weaponLevel !== 1 && m.tuned),
      traitLevels: values,
    };
  }
  const gears = {} as TrackDocument['gears'];
  for (const s of slots) {
    const choice = m.gears[s];
    if (choice.slug === unequipped) {
      gears[s] = null;
      continue;
    }
    const g = choice.slug ? data.getGear(choice.slug) : null;
    if (
      !g ||
      g.slotType !== (s.startsWith('accessory') ? 'accessory' : s) ||
      choice.levels.length !== g.traits.length
    )
      return null;
    const values: number[] = [];
    for (const [i, t] of g.traits.entries()) {
      const n = choice.levels[i];
      if (!inRange(n, 0, t.levelCount - 1)) return null;
      values.push(n);
    }
    gears[s] = { gearSlug: g.slug, artificingLevels: values };
  }
  return { operator, weapon, gears };
}
export function applyScreenshotTeam(
  scenario: ScenarioDocument,
  choices: readonly MemberChoice[],
  data: GameDataRepository,
  nextId: () => string,
) {
  if (scenario.inheritance || choices.length !== 4) throw new Error('Invalid team import target');
  const builds = choices.map((c, i) => {
    const build = resolveMember(c, scenario.tracks[i] ?? null, data);
    if (!build) throw new Error('Incomplete team configuration');
    return build;
  });
  let result = scenario;
  builds.forEach((build, i) => {
    const index = i as TrackIndex;
    if (result.tracks[index]?.operator?.operatorSlug !== build.operator.operatorSlug)
      result = setTrackOperator(result, index, build.operator, nextId());
    result = replaceTrackBuild(result, index, build, data);
  });
  resolveScenarioBuilds(result, data);
  return result;
}
