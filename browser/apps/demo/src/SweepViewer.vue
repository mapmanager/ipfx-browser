<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { InMemorySignalSource, SignalViewerWidget, type SignalViewport } from '@mapmanager/signal-viewer'
import '@mapmanager/signal-viewer/style.css'
import type { SampleWindow, Spike, Sweep } from 'ipfx-browser'
import TracePlot from './TracePlot.vue'

const props = defineProps<{ sweep: Sweep; spikes: Spike[]; stimulus?: SampleWindow; seal?: SampleWindow; showStimulus: boolean; holdX: boolean }>()
type Viewer = InstanceType<typeof SignalViewerWidget>
const viewer = ref<Viewer | null>(null)
const currentViewer = ref<Viewer | null>(null)
const plotError = ref('')
const clock = computed(() => {
  const t = props.sweep.timeSeconds
  const step = (t[t.length - 1] - t[0]) / (t.length - 1)
  if (!(step > 0) || t.some((value, i) => Math.abs(value - (t[0] + i * step)) > step * 1e-5)) return
  return { xStart: t[0], xStep: step }
})

function overlays() {
  viewer.value?.setOverlays({
    scatterSeries: [{
      id: 'spike-peaks', label: 'Spike peaks',
      points: props.spikes.flatMap((spike, i) =>
        typeof spike.peak_t === 'number' && typeof spike.peak_v === 'number'
          ? [{ id: `peak-${i}`, x: spike.peak_t, y: spike.peak_v, kind: 'peak', color: '#c14437' }] : []),
    }],
    regions: [props.stimulus, props.seal].flatMap((window, i) => window ? [{
      id: i === 0 ? 'stimulus' : 'seal-test',
      kind: i === 0 ? 'stimulus' : 'seal-test',
      xStart: props.sweep.timeSeconds[window.start], xStop: props.sweep.timeSeconds[window.end],
      color: i === 0 ? 'rgba(46, 126, 138, .15)' : 'rgba(159, 103, 34, .15)',
    }] : []),
  })
}

function setDefaults(widget: Viewer | null) {
  widget?.setHoverVisible(false)
  widget?.setLegendVisible(false)
}

watch(viewer, setDefaults, { flush: 'post' })
watch(currentViewer, setDefaults, { flush: 'post' })
watch(() => props.sweep, () => { plotError.value = '' })

function install(widget: Viewer, kind: 'voltage' | 'current', viewport?: SignalViewport) {
  const values = kind === 'voltage' ? props.sweep.voltageMv : props.sweep.currentPa
  if (!values || !clock.value) return
  const axis = kind === 'voltage' ? { label: 'Voltage', unit: 'mV' } : { label: 'Current', unit: 'pA' }
  const source = new InMemorySignalSource(
    [{ id: kind, label: axis.label, values, ...clock.value }],
    { xLabel: 'Time', xUnit: 's', yAxes: { left: axis } },
  )
  return widget.setSource(source, { initialViewport: viewport })
}

function heldViewport(widget: Viewer): SignalViewport | undefined {
  if (!props.holdX) return
  const previous = widget.getViewport()
  if (!previous) return
  const t = props.sweep.timeSeconds
  const xMin = Math.max(previous.xMin, t[0])
  const xMax = Math.min(previous.xMax, t[t.length - 1])
  if (xMin < xMax) return { xMin, xMax }
}

let installing = false
watch([viewer, currentViewer, () => props.sweep], async ([voltage, current, sweep], [oldVoltage, , oldSweep], onCleanup) => {
  if (!voltage || !clock.value) return
  let stale = false
  onCleanup(() => { stale = true; installing = false })
  installing = true
  try {
    if (voltage !== oldVoltage || sweep !== oldSweep) {
      await install(voltage, 'voltage', heldViewport(voltage))
    }
    if (stale) return
    if (current) await install(current, 'current', voltage.getViewport() ?? undefined)
    if (!stale) overlays()
  } catch (error) {
    if (!stale) plotError.value = error instanceof Error ? error.message : String(error)
  } finally {
    if (!stale) installing = false
  }
}, { flush: 'post' })

// Keep just the most recent pan/zoom request while the peer is rendering.
let mirroring = false
let pending: { target: Viewer; viewport: SignalViewport; sweep: Sweep } | undefined
async function mirror(target: Viewer | null, viewport: SignalViewport) {
  if (!target || installing) return
  pending = { target, viewport, sweep: props.sweep }
  if (mirroring) return
  mirroring = true
  try {
    while (pending) {
      const next = pending
      pending = undefined
      if (!installing && next.sweep === props.sweep &&
          (next.target === viewer.value || next.target === currentViewer.value)) {
        await next.target.setViewport(next.viewport)
      }
    }
  } finally {
    mirroring = false
  }
}

watch([() => props.spikes, () => props.stimulus, () => props.seal], overlays)
</script>

<template>
  <template v-if="clock && !plotError">
    <SignalViewerWidget ref="viewer" class="sweep-viewer" aria-label="Voltage plot"
      @view-change="mirror(currentViewer, $event)" />
    <SignalViewerWidget v-if="showStimulus && sweep.currentPa" ref="currentViewer"
      class="stimulus-viewer" aria-label="Stimulus current plot" @view-change="mirror(viewer, $event)" />
  </template>
  <template v-else>
    <p v-if="plotError" role="alert">{{ plotError }}</p>
    <TracePlot :sweep="sweep" :spikes="spikes" />
  </template>
</template>

<style scoped>
.sweep-viewer { height: 20rem; }
.stimulus-viewer { height: 10rem; margin-top: .4rem; }
</style>
