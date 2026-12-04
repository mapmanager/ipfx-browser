<script setup lang="ts">
import { computed, onUnmounted, ref, shallowRef } from 'vue'
import { createAnalysisSession, settingsSchema } from 'ipfx-browser'
import type { AnalysisResult, Sweep } from 'ipfx-browser'
import { proposeEpochs } from './epochs'
import type { NwbRecording } from './nwb'
import TracePlot from './TracePlot.vue'
import wheelMetadata from '../../../analysis-wheel.json'

const wheel = `ipfx_analysis-${wheelMetadata.version}-py3-none-any.whl`
const session = createAnalysisSession(new URL(import.meta.env.BASE_URL + wheel, document.baseURI))
const recording = shallowRef<NwbRecording>()
const sweep = shallowRef<Sweep>()
const result = shallowRef<AnalysisResult>()
const active = ref('')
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
const candidates = computed(() => sweep.value?.currentPa
  ? proposeEpochs(sweep.value.currentPa).filter(epoch => epoch.role !== 'baseline' && epoch.start < epoch.end)
  : [])
const spikeColumns = computed(() => Object.keys(result.value?.spikes[0] ?? {}))

function message(err: unknown) { return err instanceof Error ? err.message : String(err) }

function select(name: string) {
  result.value = undefined
  sweep.value = undefined
  error.value = ''
  active.value = name
  stimulus.value = -1
  seal.value = -1
  try {
    sweep.value = recording.value?.read(name)
    stimulus.value = candidates.value.findIndex(epoch => epoch.role === 'stim')
    seal.value = candidates.value.findIndex(epoch => epoch.role === 'seal_test')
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
    filename.value = file.name
    select(next.sweeps[0].name)
  } catch (err) {
    error.value = message(err)
  } finally {
    busy.value = false
  }
}

function sampleWindow(index: number) {
  const epoch = candidates.value[index]
  return epoch && { start: epoch.start, end: epoch.end }
}

async function analyze() {
  if (!sweep.value) return
  busy.value = true
  result.value = undefined
  error.value = ''
  try {
    const settings = settingsSchema.parse(JSON.parse(advanced.value))
    settings.detection.dvCutoff = dvCutoff.value
    settings.detection.filter = filterMode.value === 'custom'
      ? { mode: 'custom', cutoffKhz: cutoff.value } : { mode: filterMode.value }
    result.value = await session.analyze(sweep.value, {
      settings, stimulus: sampleWindow(stimulus.value), sealTest: sampleWindow(seal.value),
      sweepNumber: recording.value?.sweeps.find(item => item.name === active.value)?.number,
    })
  } catch (err) {
    error.value = message(err)
  } finally {
    busy.value = false
  }
}

function label(epoch: (typeof candidates.value)[number]) {
  const time = sweep.value!.timeSeconds
  return `${time[epoch.start].toFixed(3)}–${time[epoch.end].toFixed(3)} s · ${epoch.levelPa.toFixed(1)} pA`
}

onUnmounted(() => { session.dispose(); recording.value?.close() })
</script>

<template>
  <main>
    <header><h1>IPFX Current Clamp</h1><p>Open an NWB recording and analyze a sweep in your browser.</p></header>
    <section aria-label="Recording">
      <label>Local NWB file <input type="file" accept=".nwb" :disabled="busy" @change="chooseFile"></label>
      <template v-if="recording">
        <strong>{{ filename }}</strong>
        <label>Sweep
          <select :value="active" :disabled="busy" @change="select(($event.target as HTMLSelectElement).value)">
            <option v-for="item in recording.sweeps" :key="item.name" :value="item.name">{{ item.name }}</option>
          </select>
        </label>
      </template>
    </section>

    <section v-if="sweep" aria-label="Sweep analysis">
      <TracePlot :sweep="sweep" :spikes="result?.spikes ?? []" />
      <p v-if="!sweep.currentPa">This response has no matched stimulus current. Voltage-only spike analysis is available.</p>
      <form @submit.prevent="analyze">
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
        </fieldset>
      </form>
    </section>
    <p v-if="busy" role="status">Working…</p>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <section v-if="result" aria-label="Results">
      <h2>{{ result.spikes.length }} detected spikes</h2>
      <div v-if="spikeColumns.length" class="table-scroll" tabindex="0" aria-label="Spike features">
        <table><thead><tr><th v-for="name in spikeColumns" :key="name">{{ name }}</th></tr></thead>
          <tbody><tr v-for="(row, index) in result.spikes" :key="index">
            <td v-for="name in spikeColumns" :key="name">{{ row[name] ?? '—' }}</td>
          </tr></tbody>
        </table>
      </div>
      <details open><summary>Spike train</summary><pre>{{ JSON.stringify(result.train, null, 2) }}</pre></details>
      <details open><summary>Sweep QC</summary><pre>{{ JSON.stringify(result.qc, null, 2) }}</pre></details>
      <details open><summary>Seal-test passives</summary><pre>{{ JSON.stringify(result.passives, null, 2) }}</pre></details>
      <details><summary>Analysis settings and versions</summary><pre>{{ JSON.stringify(result.provenance, null, 2) }}</pre></details>
    </section>
  </main>
</template>
