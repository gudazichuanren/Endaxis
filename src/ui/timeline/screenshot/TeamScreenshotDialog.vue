<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef } from 'vue';
import { useI18n } from 'vue-i18n';
import { EaButton, EaDialog } from '@/design-system';
import InputRegionBoundary from '../../keyboard/InputRegionBoundary.vue';
import { getOperatorGameName } from '../../gameText';
import type {
  GameDataBrowser,
  GameDataRepository,
} from '../../../core/game-data/gameDataRepository';
import type { ScenarioDocument } from '../../../core/project/schema';
import { resolveScenarioMarkerTrack } from '../../../core/project/scenarioMarkers';
import { initialChoice, resolveMember, type MemberChoice } from './teamBuild';
import { recognizeTeam, type CardReading } from './recognizeTeam';
import MemberReview from './MemberReview.vue';

const props = defineProps<{
  scenario: ScenarioDocument;
  data: GameDataRepository & GameDataBrowser;
  apply: (choices: MemberChoice[]) => boolean;
}>();
const emit = defineEmits<{ close: [] }>();
const { t, locale } = useI18n();
const fileInput = ref<HTMLInputElement>();
const readings = shallowRef<CardReading[]>([]);
const members = ref<MemberChoice[]>([]);
const active = ref(0);
const busy = ref(false),
  error = ref('');
let controller: AbortController | undefined;
function close() {
  controller?.abort();
  emit('close');
}
onBeforeUnmount(() => controller?.abort());
async function read(event: Event) {
  const input = event.target as HTMLInputElement,
    file = input.files?.[0];
  if (!file) return;
  input.value = '';
  controller?.abort();
  const job = new AbortController();
  controller = job;
  readings.value = [];
  members.value = [];
  active.value = 0;
  busy.value = true;
  error.value = '';
  try {
    const result = await recognizeTeam(file, props.data, job.signal);
    job.signal.throwIfAborted();
    if (!result.length) {
      error.value = t('teamScan.badLayout');
      return;
    }
    members.value = result.map((r, i) =>
      initialChoice(r, props.scenario.tracks[i] ?? null, props.data),
    );
    readings.value = result;
  } catch {
    if (!job.signal.aborted) error.value = t('teamScan.readError');
  } finally {
    if (controller === job) busy.value = false;
  }
}
const ready = computed(() =>
  members.value.map((m, i) =>
    Boolean(resolveMember(m, props.scenario.tracks[i] ?? null, props.data)),
  ),
);
const pending = computed(() => ready.value.filter(v => !v).length);
const changes = computed(() =>
  members.value.flatMap((m, i) => {
    const tr = props.scenario.tracks[i];
    if (!m.operator || m.operator === tr?.operator?.operatorSlug) return [];
    const consumables = props.scenario.markers.filter(
      marker =>
        marker.kind === 'consumableUse' &&
        resolveScenarioMarkerTrack(props.scenario.tracks, marker.owner) === i,
    ).length;
    if (!tr?.operator)
      return consumables ? [t('teamScan.clearConsumables', { n: i + 1, consumables })] : [];
    const casts = new Set(tr.skillCasts.map(c => c.id));
    const links = props.scenario.connections.filter(
      c => casts.has(c.from.skillCastId) || casts.has(c.to.skillCastId),
    ).length;
    return [
      t('teamScan.replace', {
        n: i + 1,
        name: name(tr.operator.operatorSlug),
        casts: casts.size,
        links,
        consumables,
      }),
    ];
  }),
);
function name(slug: string | null) {
  const op = slug ? props.data.getOperator(slug) : null;
  return (
    op?.displayName ??
    (op ? getOperatorGameName(op.assetSlug ?? op.slug, locale.value) : t('teamScan.choose'))
  );
}
function applyTeam() {
  if (busy.value || members.value.length !== 4 || pending.value || props.scenario.inheritance)
    return;
  try {
    if (props.apply(members.value)) close();
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e);
  }
}
</script>
<template>
  <InputRegionBoundary label="team-screenshot" :active="true" modal>
    <EaDialog
      :model-value="true"
      :title="t('teamScan.title')"
      size="lg"
      scroll-mode="body"
      @close="close"
    >
      <div class="scan-body">
        <p>{{ t('teamScan.instructions') }}</p>
        <input
          ref="fileInput"
          hidden
          type="file"
          accept="image/png,image/jpeg,image/webp"
          @change="read"
        />
        <EaButton @click="fileInput?.click()">{{ t('teamScan.file') }}</EaButton>
        <span v-if="busy" role="status">{{ t('teamScan.scanning') }}</span>
        <p v-if="error" role="alert">{{ error }}</p>
        <template v-if="readings.length">
          <nav :aria-label="t('teamScan.operator')">
            <EaButton
              v-for="(member, i) in members"
              :key="i"
              :pressed="i === active"
              :variant="i === active ? 'primary' : 'secondary'"
              @click="active = i"
            >
              {{ i + 1 }} · {{ name(member.operator) }}
              <span v-if="!ready[i]">{{ t('teamScan.pending') }}</span></EaButton
            >
          </nav>
          <MemberReview
            :key="active"
            :member="members[active]!"
            :track="scenario.tracks[active] ?? null"
            :reading="readings[active]!"
            :data="data"
          />
        </template>
      </div>
      <template #footer>
        <div v-if="changes.length" class="impact" role="status">
          <div v-for="line in changes" :key="line">{{ line }}</div>
        </div>
        <div class="actions">
          <span v-if="pending">{{ t('teamScan.remaining', { n: pending }) }}</span>
          <EaButton @click="close">{{ t('common.cancel') }}</EaButton>
          <EaButton
            variant="primary"
            :disabled="busy || members.length !== 4 || !!pending || !!scenario.inheritance"
            @click="applyTeam"
            >{{ t('teamScan.apply') }}</EaButton
          >
        </div>
      </template>
    </EaDialog>
  </InputRegionBoundary>
</template>
<style scoped>
.scan-body p {
  margin: 0 0 12px;
}
.scan-body nav,
.actions {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
  align-items: center;
}
.scan-body nav {
  margin: 14px 0 10px;
}
.scan-body nav span {
  font-size: 0.8em;
}
.actions {
  justify-content: flex-end;
}
.actions > span {
  margin-right: auto;
}
.impact {
  margin-bottom: 8px;
  text-align: left;
  color: var(--el-color-warning);
}
[role='alert'] {
  color: var(--el-color-danger);
}
</style>
