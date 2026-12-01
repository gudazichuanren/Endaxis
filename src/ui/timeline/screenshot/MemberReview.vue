<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { EaButton } from '@/design-system';
import type {
  GameDataRepository,
  GameDataBrowser,
} from '../../../core/game-data/gameDataRepository';
import type { GearDefinition } from '../../../core/game-data/equipmentDefinition';
import type { TrackDocument } from '../../../core/project/schema';
import {
  getOperatorGameName,
  getWeaponGameName,
  getGearPieceGameName,
  getGearSetGameName,
} from '../../gameText';
import { getGearDefinitionSelectionAffixRows } from '../library/gearAffixPresentation';
import { slots, type Slot, type Ring } from './cardPixels';
import { levels, unequipped, setGear, traitRange, type MemberChoice } from './teamBuild';
import type { CardReading } from './recognizeTeam';

const props = defineProps<{
  reading: CardReading;
  member: MemberChoice;
  track: TrackDocument | null;
  data: GameDataBrowser & GameDataRepository;
}>();
const { t, locale } = useI18n();
const op = computed(() => props.data.getOperator(props.member.operator ?? ''));
const weapon = computed(() => props.data.getWeapon(props.member.weapon ?? ''));
const opOptions = computed(() =>
  ordered(props.data.getOperators(), props.reading.operator.candidates),
);
const weaponOptions = computed(() =>
  ordered(
    props.data.getWeapons().filter(w => !op.value || w.weaponType === op.value.weaponType),
    props.reading.weapon.candidates,
  ),
);
function ordered<T extends { slug: string }>(items: readonly T[], candidates: readonly string[]) {
  const order = (s: string) => {
    const i = candidates.indexOf(s);
    return i < 0 ? Infinity : i;
  };
  return [...items].sort((a, b) => order(a.slug) - order(b.slug));
}
function changeOp() {
  props.member.promoted =
    props.track?.operator?.operatorSlug === props.member.operator
      ? props.track.operator.promoted
      : true;
  if (weapon.value && weapon.value.weaponType !== op.value?.weaponType) props.member.weapon = null;
  changeWeapon();
}
function changeWeapon() {
  const track = props.track;
  props.member.tuned =
    track?.operator?.operatorSlug === props.member.operator &&
    track?.weapon?.weaponSlug === props.member.weapon
      ? track.weapon.tuned
      : true;
}
const gearOptions = computed(
  () =>
    Object.fromEntries(
      slots.map(s => [
        s,
        ordered(
          props.data
            .getGears()
            .filter(g => g.slotType === (s.startsWith('accessory') ? 'accessory' : s)),
          props.reading.gears[s].art.candidates,
        ),
      ]),
    ) as Record<Slot, GearDefinition[]>,
);
function gear(s: Slot) {
  return props.data.getGear(props.member.gears[s].slug ?? '');
}
function pick(s: Slot, slug: string) {
  setGear(props.member.gears[s], slug, props.data.getGear(slug));
}
function changeRing(s: Slot, ring: Ring) {
  const g = props.member.gears[s];
  g.ring = ring;
  setGear(g, g.slug, gear(s));
}
function gearName(g: GearDefinition) {
  return g.displayName ?? getGearPieceGameName(g.slug, locale.value);
}
function facts(g: GearDefinition) {
  return [
    t('teamScan.requirement', { level: g.levelRequirement }),
    g.gearSetSlug
      ? getGearSetGameName(g.gearSetSlug, locale.value)
      : t('timeline.gearDialog.noSet'),
    ...getGearDefinitionSelectionAffixRows(g, t).map(r => r.title),
  ].join(' · ');
}
function fieldValue(e: Event) {
  return (e.target as HTMLSelectElement).value;
}
function choices(min: number, max: number) {
  return Array.from({ length: Math.max(0, max - min + 1) }, (_, i) => i + min);
}
</script>
<template>
  <div class="member-review">
    <section class="identity">
      <img :src="reading.portrait" :alt="t('teamScan.operator')" />
      <div class="fields">
        <label
          >{{ t('teamScan.operator')
          }}<select v-model="member.operator" @change="changeOp">
            <option disabled :value="null">{{ t('teamScan.choose') }}</option>
            <option v-for="o in opOptions" :key="o.slug" :value="o.slug">
              {{ o.displayName ?? getOperatorGameName(o.assetSlug ?? o.slug, locale) }}
            </option>
          </select></label
        >
        <label
          >{{ t('teamScan.level') }}
          <small v-if="reading.operatorLevel !== null">{{
            t('teamScan.read', { value: reading.operatorLevel })
          }}</small
          ><select v-model="member.level">
            <option disabled :value="null">{{ t('teamScan.choose') }}</option>
            <option v-for="n in levels" :key="n" :value="n">{{ n }}</option>
          </select></label
        >
        <label
          >{{ t('teamScan.potential')
          }}<select v-model="member.potential">
            <option disabled :value="null">{{ t('teamScan.choose') }}</option>
            <option v-for="n in choices(0, 5)" :key="n" :value="n">{{ n }}</option>
          </select></label
        >
        <label v-if="member.level && member.level !== 1 && member.level !== 90"
          ><input type="checkbox" v-model="member.promoted" /> {{ t('teamScan.promoted') }}</label
        >
      </div>
    </section>
    <section class="weapon">
      <img :src="reading.weaponCrop" :alt="t('teamScan.weapon')" />
      <div class="fields">
        <label
          >{{ t('teamScan.weapon')
          }}<select v-model="member.weapon" @change="changeWeapon">
            <option disabled :value="null">{{ t('teamScan.choose') }}</option>
            <option :value="unequipped">{{ t('teamScan.empty') }}</option>
            <option v-for="w in weaponOptions" :value="w.slug" :key="w.slug">
              {{ w.displayName ?? getWeaponGameName(w.assetSlug ?? w.slug, locale) }}
            </option>
          </select></label
        >
        <template v-if="member.weapon !== unequipped">
          <label
            >{{ t('teamScan.level') }}
            <small v-if="reading.weaponLevel !== null">{{
              t('teamScan.read', { value: reading.weaponLevel })
            }}</small
            ><select v-model="member.weaponLevel">
              <option disabled :value="null">{{ t('teamScan.choose') }}</option>
              <option v-for="n in levels" :key="n" :value="n">{{ n }}</option>
            </select></label
          >
          <label
            >{{ t('teamScan.potential')
            }}<select v-model="member.weaponPotential">
              <option disabled :value="null">{{ t('teamScan.choose') }}</option>
              <option v-for="n in choices(0, 5)" :key="n" :value="n">{{ n }}</option>
            </select></label
          >
          <label v-if="member.weaponLevel && member.weaponLevel !== 1 && member.weaponLevel !== 90"
            ><input type="checkbox" v-model="member.tuned" /> {{ t('teamScan.tuned') }}</label
          >
          <label v-for="(_, i) in weapon?.traits" :key="i"
            >{{ t('objectOrigins.traitNumber', { number: i + 1 })
            }}<select v-model="member.traits[i]">
              <option disabled :value="null">{{ t('teamScan.choose') }}</option>
              <option
                v-for="n in choices(
                  traitRange(weapon!, i, member).min,
                  traitRange(weapon!, i, member).max,
                )"
                :key="n"
                :value="n"
              >
                {{ n }}
              </option>
            </select></label
          >
        </template>
      </div>
    </section>
    <section v-for="s in slots" :key="s" class="gear">
      <div class="gear-head">
        <img :src="reading.gears[s].crop" :alt="t('timelineGrid.equipmentSlot.' + s)" />
        <label
          >{{ t('timelineGrid.equipmentSlot.' + s)
          }}<select :value="member.gears[s].slug ?? ''" @change="pick(s, fieldValue($event))">
            <option disabled value="">{{ t('teamScan.choose') }}</option>
            <option :value="unequipped">{{ t('teamScan.empty') }}</option>
            <option v-for="g in gearOptions[s]" :value="g.slug" :key="g.slug">
              {{ gearName(g) }}
            </option>
          </select></label
        >
      </div>
      <small v-if="reading.gears[s].incompleteCatalog && !member.gears[s].slug">{{
        t('teamScan.incompleteCatalog')
      }}</small>
      <div
        v-if="!member.gears[s].slug && reading.gears[s].art.candidates.length"
        class="candidates"
      >
        <strong>{{ t('teamScan.compare') }}</strong>
        <div
          v-for="g in gearOptions[s].filter(g => reading.gears[s].art.candidates.includes(g.slug))"
          :key="g.slug"
        >
          <EaButton size="sm" @click="pick(s, g.slug)">{{ gearName(g) }}</EaButton
          ><small>{{ facts(g) }}</small>
        </div>
      </div>
      <template v-if="gear(s)">
        <small>{{ facts(gear(s)!) }}</small>
        <div class="fields">
          <label
            >{{ t('teamScan.refine')
            }}<select
              :value="member.gears[s].ring"
              @change="changeRing(s, fieldValue($event) as Ring)"
            >
              <option
                v-for="mode in ['base', 'full', 'partial', 'unknown']"
                :key="mode"
                :value="mode"
                :disabled="mode === 'unknown'"
              >
                {{ t('teamScan.' + mode) }}
              </option>
            </select></label
          >
          <label v-for="(row, i) in getGearDefinitionSelectionAffixRows(gear(s)!, t)" :key="row.key"
            >{{ row.label
            }}<select
              v-model="member.gears[s].levels[i]"
              :disabled="['base', 'full'].includes(member.gears[s].ring)"
            >
              <option disabled :value="null">{{ t('teamScan.choose') }}</option>
              <option v-for="n in gear(s)!.traits[i]!.levelCount" :key="n" :value="n - 1">
                {{ n - 1 }}
              </option>
            </select></label
          >
        </div>
      </template>
    </section>
  </div>
</template>
<style scoped>
.member-review {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}
section {
  min-width: 0;
  border: 1px solid var(--el-border-color);
  border-radius: 6px;
  padding: 12px;
  display: flex;
  gap: 10px;
  align-items: flex-start;
}
.fields {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  min-width: 0;
  align-items: end;
}
label {
  display: block;
  font-weight: 600;
  min-width: 0;
}
select {
  display: block;
  max-width: 100%;
  margin-top: 3px;
  padding: 4px;
  border: 1px solid var(--el-border-color);
  border-radius: 4px;
  color: var(--el-text-color-primary);
  background: var(--el-bg-color);
}
select:has(option:checked:disabled) {
  border-color: var(--el-color-warning);
}
.identity img {
  width: 68px;
  border-radius: 4px;
}
.weapon {
  flex-direction: column;
}
.weapon img {
  width: 148px;
}
.gear {
  flex-direction: column;
}
.gear-head {
  display: flex;
  align-items: center;
  gap: 10px;
  max-width: 100%;
}
.gear-head img {
  width: 72px;
}
.gear small,
.candidates small {
  display: block;
}
small {
  color: var(--el-text-color-secondary);
  font-weight: 400;
}
.candidates {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(140px, 100%), 1fr));
  gap: 6px;
}
.candidates strong {
  grid-column: 1/-1;
}
@media (max-width: 680px) {
  .member-review {
    grid-template-columns: 1fr;
  }
}
</style>
