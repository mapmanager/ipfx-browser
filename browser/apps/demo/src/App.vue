<script setup lang="ts">
import { computed, onUnmounted, ref, shallowRef, watch } from 'vue'
import { analysisResultMetadata, analyzeFi, analysisWheelFilename, createAnalysisSession, proposeRecordingEpochs, settingsSchema, summarizeBatch } from 'ipfx-browser'
import type { AnalysisReadiness, AnalysisResult, BatchResult, FiPoint, FiResult, RecordingEpoch, Sweep } from 'ipfx-browser'
import type { NwbRecording } from './nwb'
import BatchSummary from './BatchSummary.vue'
import FiPlot from './FiPlot.vue'
import ResultFields from './ResultFields.vue'
import SweepViewer from './SweepViewer.vue'

const session = createAnalysisSession(new URL(import.meta.env.BASE_URL + analysisWheelFilename, document.baseURI))
const readiness = shallowRef<AnalysisReadiness>({ stage: 'idle' })
const unsubscribe = session.subscribeReadiness(state => { readiness.value = state })
const recording = shallowRef<NwbRecording>()
const sweep = shallowRef<Sweep>()
const fiResult = shallowRef<FiResult>()
const hasBatchResults = ref(false)
const batchSummary = computed(() => hasBatchResults.value ? summarizeBatch(results.value) : undefined)
const results = shallowRef(new Map<string, BatchResult>())
const result = computed<AnalysisResult | undefined>(() => {
  const entry = results.value.get(active.value)
  return entry?.status === 'ok' ? entry.result : undefined
})
const sweepError = computed(() => {
  const entry = results.value.get(active.value)
  return entry?.status === 'error' ? entry.error : ''
})
const progress = ref('')
const analyzing = ref(false)
const startupLabels = {
  'starting-python': 'Starting Python…',
  'loading-packages': 'Loading analysis packages…',
  'checking-ipfx': 'Checking IPFX…',
} as const
const preparing = computed(() => readiness.value.stage in startupLabels)
const status = computed(() => {
  if (progress.value) return progress.value
  const state = readiness.value.stage
  if (state in startupLabels) {
    const label = startupLabels[state as keyof typeof startupLabels]
    return analyzing.value ? `Analysis queued. ${label}` : label
  }
  if (analyzing.value && state === 'ready') return 'Analyzing…'
  if (busy.value && !analyzing.value) return 'Opening recording…'
  return recording.value && state === 'ready' ? 'IPFX ready.' : ''
})
const referenceTime = shallowRef<Float64Array>()
const candidates = shallowRef<RecordingEpoch[]>([])
const active = ref('')
const recordingKey = ref(0)
const showStimulus = ref(true)
const holdX = ref(false)
const activeIndex = computed(() => recording.value?.sweeps.findIndex(item => item.name === active.value) ?? -1)
function moveSweep(offset: number) {
  const target = recording.value?.sweeps[activeIndex.value + offset]
  if (target) select(target.name)
}
const filename = ref('')
const busy = ref(false)
const error = ref('')
const stimulus = ref(-1)
const seal = ref(-1)
const filterMode = ref<'default' | 'off' | 'custom'>('off')
const cutoff = ref(5)
const defaults = settingsSchema.parse({})
const dvCutoff = ref(defaults.detection.dvCutoff)
const advanced = ref(JSON.stringify({
  ...defaults,
  detection: {
    maxIntervalSeconds: defaults.detection.maxIntervalSeconds,
    minHeightMv: defaults.detection.minHeightMv,
    minPeakMv: defaults.detection.minPeakMv,
    thresholdFraction: defaults.detection.thresholdFraction,
  },
}, null, 2))
const spikeColumns = computed(() => Object.keys(result.value?.spikes[0] ?? {}))

function message(err: unknown) { return err instanceof Error ? err.message : String(err) }

function prepare() {
  // Failures are displayed from the shared session state.
  void session.prepare().catch(() => {})
}

function select(name: string) {
  sweep.value = undefined
  error.value = ''
  active.value = name
  try {
    sweep.value = recording.value?.read(name)
  } catch (err) {
    error.value = message(err)
  }
}

async function chooseFile(event: Event) {
  const input = event.currentTarget as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  input.value = ''
  busy.value = true
  error.value = ''
  try {
    const { openNwb } = await import('./nwb')
    const next = await openNwb(file)
    recording.value?.close()
    recording.value = next
    recordingKey.value++
    showStimulus.value = true
    filename.value = file.name
    progress.value = ''
    results.value = new Map()
    fiResult.value = undefined
    hasBatchResults.value = false
    candidates.value = []
    referenceTime.value = undefined
    stimulus.value = -1
    seal.value = -1
    select(next.sweeps[0].name)
    const protocol = inspectProtocol(next)
    referenceTime.value = protocol.time
    candidates.value = protocol.epochs
    stimulus.value = candidates.value.findIndex(epoch => epoch.role === 'stim')
    seal.value = candidates.value.findIndex(epoch => epoch.role === 'seal_test')
    if (sweep.value) prepare()
    if (protocol.skipped) error.value = `Shared windows inferred without ${protocol.skipped} unreadable or differently sampled sweep(s).`
  } catch (err) {
    error.value = message(err)
  } finally {
    busy.value = false
  }
}

function sharesClock(time: Float64Array, reference: Float64Array) {
  return time.length === reference.length && time.every((value, i) => Math.abs(value - reference[i]) <= 1e-8)
}

function inspectProtocol(file: NwbRecording) {
  let time: Float64Array | undefined
  let skipped = 0
  function* commands() {
    for (const ref of file.sweeps) {
      try {
        const trace = file.read(ref.name)
        if (!trace.currentPa) continue
        time ??= trace.timeSeconds
        if (sharesClock(trace.timeSeconds, time)) yield trace.currentPa
        else skipped++
      } catch {
        skipped++
      }
    }
  }
  return { epochs: proposeRecordingEpochs(commands()).filter(epoch => epoch.role !== 'baseline' && epoch.start < epoch.end), time, skipped }
}

function sampleWindow(index: number) {
  const epoch = candidates.value[index]
  return epoch && { start: epoch.start, end: epoch.end }
}

const stimWindow = computed(() => sampleWindow(stimulus.value))
const sealWindow = computed(() => sampleWindow(seal.value))
const canDisplayWindows = computed(() => sweep.value && referenceTime.value &&
  sharesClock(sweep.value.timeSeconds, referenceTime.value))

async function analyze(all = false) {
  const file = recording.value
  const selected = sweep.value
  const selectedName = active.value
  const clock = referenceTime.value
  if (!file || !selected || busy.value) return
  analyzing.value = true
  busy.value = true
  progress.value = ''
  error.value = ''
  try {
    const settings = settingsSchema.parse(JSON.parse(advanced.value))
    settings.detection.dvCutoff = dvCutoff.value
    settings.detection.filter = filterMode.value === 'custom'
      ? { mode: 'custom', cutoffKhz: cutoff.value } : { mode: filterMode.value }
    const refs = all ? file.sweeps : file.sweeps.filter(item => item.name === selectedName)
    const defaults = { settings, stimulus: stimWindow.value, sealTest: sealWindow.value }
    const amplitudes = new Map<string, number>()
    const batch = await session.analyzeBatch(refs.map(item => ({
      id: item.name,
      options: { sweepNumber: item.number },
      load() {
        const trace = item.name === selectedName ? selected : file.read(item.name)
        if ((defaults.stimulus || defaults.sealTest) && clock &&
            !sharesClock(trace.timeSeconds, clock)) {
          throw new Error('This sweep does not share the recording window sample clock.')
        }
        const window = defaults.stimulus
        const current = trace.currentPa
        if (all && window && current && window.start > 0 && window.end < current.length) {
          const level = current[window.start]
          const holding = current[window.start - 1]
          if (Number.isFinite(level) && Number.isFinite(holding) &&
              current.subarray(window.start, window.end + 1).every(value => Math.abs(value - level) <= 1e-6)) {
            amplitudes.set(item.name, level - holding)
          }
        }
        return trace
      },
    })), {
      defaults,
      onProgress: ({ completed, total }) => { progress.value = `Analyzed ${completed} of ${total} sweeps.` },
    })
    results.value = all ? batch : new Map([...results.value, ...batch])
    if (all) {
      hasBatchResults.value = true
      const points: FiPoint[] = []
      for (const [sweepId, entry] of batch) {
        if (entry.status !== 'ok' || entry.result.train.status !== 'ok') continue
        const currentPa = amplitudes.get(sweepId)
        const rateHz = entry.result.train.value.avg_rate
        if (currentPa !== undefined && typeof rateHz === 'number' && Number.isFinite(rateHz) && rateHz >= 0) {
          points.push({ sweepId, currentPa, rateHz })
        }
      }
      fiResult.value = analyzeFi(points)
    }
    const failures = [...batch.values()].filter(entry => entry.status === 'error').length
    if (failures && all) error.value = `${failures} sweep(s) failed. Select a sweep to see its result.`
  } catch (err) {
    if (readiness.value.stage !== 'failed') error.value = message(err)
  } finally {
    analyzing.value = false
    busy.value = false
  }
}

function label(epoch: RecordingEpoch) {
  const time = referenceTime.value!
  const current = canDisplayWindows.value ? sweep.value?.currentPa : undefined
  const level = current ? ` · ${(current[epoch.start] - current[0]).toFixed(1)} pA` : ''
  const role = epoch.role === 'unknown' ? ' · unassigned' : ''
  return `${time[epoch.start].toFixed(3)}–${time[epoch.end].toFixed(3)} s${level}${role}`
}

watch([stimulus, seal, dvCutoff, filterMode, cutoff, advanced], () => {
  results.value = new Map()
  fiResult.value = undefined
  hasBatchResults.value = false
  progress.value = ''
})

onUnmounted(() => { unsubscribe(); session.dispose(); recording.value?.close() })
</script>

<template>
  <main>
    <header><h1>IPFX Current Clamp</h1><p>Open an NWB recording and analyze a sweep in your browser.</p></header>
    <section aria-label="Recording">
      <label>Local NWB file <input type="file" accept=".nwb" :disabled="busy" @change="chooseFile"></label>
      <template v-if="recording">
        <strong>{{ filename }}</strong>
        <div class="sweep-toolbar" role="group" aria-label="Sweep controls">
          <label for="recording-sweep">Sweep</label>
          <button type="button" aria-label="Previous sweep" :disabled="busy || activeIndex <= 0"
            @click="moveSweep(-1)">‹</button>
          <select id="recording-sweep" :value="active" :disabled="busy" @change="select(($event.target as HTMLSelectElement).value)">
            <option v-for="item in recording.sweeps" :key="item.name" :value="item.name">{{ item.name }}</option>
          </select>
          <button type="button" aria-label="Next sweep" :disabled="busy || activeIndex >= recording.sweeps.length - 1"
            @click="moveSweep(1)">›</button>
          <label><input v-model="showStimulus" type="checkbox" :disabled="!sweep?.currentPa"> Stimulus</label>
          <label><input v-model="holdX" type="checkbox"> Hold X</label>
        </div>
      </template>
    </section>

    <section v-if="sweep" aria-label="Sweep analysis">
      <SweepViewer :key="recordingKey" :sweep="sweep" :spikes="result?.spikes ?? []"
        :show-stimulus="showStimulus" :hold-x="holdX"
        :stimulus="canDisplayWindows ? stimWindow : undefined" :seal="canDisplayWindows ? sealWindow : undefined" />
      <p v-if="!sweep.currentPa">This response has no matched stimulus current. Voltage-only spike analysis is available.</p>
      <form @submit.prevent="analyze()">
        <fieldset :disabled="busy">
          <div class="fields">
            <label>Stimulus window
              <select v-model.number="stimulus">
                <option :value="-1">Whole trace for spikes</option>
                <option v-for="(epoch, index) in candidates" :key="epoch.start" :value="index">{{ label(epoch) }}</option>
              </select>
            </label>
            <label>Seal-test window
              <select v-model.number="seal">
                <option :value="-1">None</option>
                <option v-for="(epoch, index) in candidates" :key="epoch.start" :value="index">{{ label(epoch) }}</option>
              </select>
            </label>
            <label>Derivative cutoff (V/s) <input v-model.number="dvCutoff" type="number" step="any" required></label>
            <label>Detection filter
              <select v-model="filterMode">
                <option value="default">IPFX default</option><option value="off">Off</option><option value="custom">Custom</option>
              </select>
            </label>
            <label v-if="filterMode === 'custom'">Filter cutoff (kHz)
              <input v-model.number="cutoff" type="number" step="any" required>
            </label>
          </div>
          <details>
            <summary>Advanced settings</summary>
            <label>Additional settings JSON
              <textarea v-model="advanced" rows="12" spellcheck="false"></textarea>
            </label>
          </details>
          <button>Analyze sweep</button>
          <button type="button" @click="analyze(true)">Analyze all sweeps</button>
        </fieldset>
      </form>
    </section>
    <p v-if="status" role="status">
      <progress v-if="preparing" aria-hidden="true"></progress> {{ status }}
    </p>
    <div v-if="readiness.stage === 'failed'">
      <p class="error" role="alert">IPFX startup failed. {{ readiness.error }}</p>
      <button type="button" :disabled="busy" @click="prepare">Retry loading IPFX</button>
    </div>
    <p v-if="sweepError" class="error" role="alert">{{ sweepError }}</p>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <BatchSummary v-if="batchSummary" :summary="batchSummary" :active="active" @select="!busy && select($event)" />
    <FiPlot v-if="fiResult" :result="fiResult" />
    <section v-if="result" aria-label="Results">
      <h2>{{ result.spikes.length }} detected spikes</h2>
      <p>Sweep {{ active }}</p>
      <div v-if="spikeColumns.length" class="table-scroll" tabindex="0" aria-label="Spike features">
        <table aria-label="Spike features"><thead><tr><th v-for="name in spikeColumns" :key="name" :data-field="name"
          :title="analysisResultMetadata.spikes[name]?.description">
          {{ analysisResultMetadata.spikes[name]?.label ?? name }}
          <template v-if="analysisResultMetadata.spikes[name]?.unit"> ({{ analysisResultMetadata.spikes[name]?.unit }})</template>
        </th></tr></thead>
          <tbody><tr v-for="(row, index) in result.spikes" :key="index">
            <td v-for="name in spikeColumns" :key="name">{{ row[name] ?? '—' }}</td>
          </tr></tbody>
        </table>
      </div>
      <details open>
        <summary>Spike train</summary>
        <ResultFields v-if="result.train.status === 'ok'" :values="result.train.value" :fields="analysisResultMetadata.train" />
        <p v-else>{{ result.train.reason }}</p>
        <details><summary>Raw spike train JSON</summary><pre>{{ JSON.stringify(result.train, null, 2) }}</pre></details>
      </details>
      <details open>
        <summary>Sweep QC</summary>
        <template v-if="result.qc.status === 'ok'">
          <p :title="analysisResultMetadata.qc.passed.description">QC {{ result.qc.value.passed ? 'passed' : 'failed' }}.</p>
          <ul v-if="result.qc.value.reasons.length" :aria-label="analysisResultMetadata.qc.reasons.label">
            <li v-for="reason in result.qc.value.reasons" :key="reason">{{ reason }}</li>
          </ul>
          <ResultFields :values="result.qc.value.metrics" :fields="analysisResultMetadata.qc.metrics" />
        </template>
        <p v-else>{{ result.qc.reason }}</p>
        <details><summary>Raw sweep QC JSON</summary><pre>{{ JSON.stringify(result.qc, null, 2) }}</pre></details>
      </details>
      <details open>
        <summary>Seal-test passives</summary>
        <ResultFields v-if="result.passives.status === 'ok'" :values="result.passives.value.values"
          :fields="analysisResultMetadata.passives" :issues="result.passives.value.issues" />
        <p v-else>{{ result.passives.reason }}</p>
        <details><summary>Raw seal-test passives JSON</summary><pre>{{ JSON.stringify(result.passives, null, 2) }}</pre></details>
      </details>
      <details><summary>Analysis settings and versions</summary><pre>{{ JSON.stringify(result.provenance, null, 2) }}</pre></details>
    </section>
  </main>
</template>
