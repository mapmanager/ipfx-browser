<script setup lang="ts">
import { computed } from 'vue'
import { analysisResultMetadata, type FiResult } from 'ipfx-browser'

const fields = analysisResultMetadata.fi
const props = defineProps<{ result: FiResult }>()
const format = (value: number) => Number(value.toPrecision(4)).toString()

const plot = computed(() => {
  const { points, fit } = props.result
  if (!points.length) return
  const fitIds = new Set(fit.status === 'ok' ? fit.value.sweepIds : [])
  const fitted = points.filter(point => fitIds.has(point.sweepId))
  const segment = fit.status === 'ok' ? [fitted[0], fitted[fitted.length - 1]].map(({ currentPa }) => ({
    currentPa, rateHz: fit.value.interceptHz + fit.value.slopeHzPerPa * currentPa,
  })) : []
  const xMin = points[0].currentPa
  const xMax = points[points.length - 1].currentPa
  const xLow = xMin === xMax ? xMin - 1 : xMin
  const xHigh = xMin === xMax ? xMax + 1 : xMax
  const yLow = Math.min(0, ...segment.map(point => point.rateHz))
  const yHigh = Math.max(1, ...points.map(point => point.rateHz), ...segment.map(point => point.rateHz))
  const x = (value: number) => 68 + 538 * (value - xLow) / (xHigh - xLow)
  const y = (value: number) => 197 - 173 * (value - yLow) / (yHigh - yLow)
  const ticks = (min: number, max: number) => Array.from({ length: 5 }, (_, i) => min + (max - min) * i / 4)
  return { x, y, fitIds, segment, xTicks: ticks(xLow, xHigh), yTicks: ticks(yLow, yHigh) }
})
</script>

<template>
  <section aria-label="Firing rate versus current">
    <h2>Firing rate versus current</h2>
    <p v-if="!plot">No usable f–I points. Analyze sweeps with a square stimulus window and matched current data.</p>
    <template v-else>
      <p>
        <strong :title="fields.rheobasePa.description">{{ fields.rheobasePa.label }}:</strong> {{ result.rheobasePa === null ? 'Unavailable' : `${format(result.rheobasePa)} ${fields.rheobasePa.unit}` }}
        <template v-if="result.fit.status === 'ok'">
          · <strong :title="fields.fit.slopeHzPerPa.description">{{ fields.fit.slopeHzPerPa.label }}:</strong> {{ format(result.fit.value.slopeHzPerPa) }} {{ fields.fit.slopeHzPerPa.unit }}
        </template>
      </p>
      <p v-if="result.fit.status === 'unavailable'">{{ result.fit.reason }}</p>
      <svg viewBox="0 0 640 245" role="img" aria-label="Firing rate versus current scatter plot" class="fi-plot">
        <path d="M68 24V197H606" fill="none" stroke="currentColor" />
        <text v-for="tick in plot.xTicks" :key="tick" :x="plot.x(tick)" y="215" text-anchor="middle">{{ format(tick) }}</text>
        <text v-for="tick in plot.yTicks" :key="tick" x="59" :y="plot.y(tick) + 4" text-anchor="end">{{ format(tick) }}</text>
        <text x="337" y="237" text-anchor="middle">{{ fields.points.currentPa.label }} ({{ fields.points.currentPa.unit }})</text>
        <text x="18" y="111" transform="rotate(-90 18 111)" text-anchor="middle">{{ fields.points.rateHz.label }} ({{ fields.points.rateHz.unit }})</text>
        <polyline v-if="plot.segment.length"
          :points="plot.segment.map(point => `${plot!.x(point.currentPa)},${plot!.y(point.rateHz)}`).join(' ')"
          fill="none" stroke="#126760" stroke-width="2" />
        <circle v-for="point in result.points" :key="point.sweepId"
          :cx="plot.x(point.currentPa)" :cy="plot.y(point.rateHz)" r="4"
          :fill="plot.fitIds.has(point.sweepId) ? '#126760' : 'white'" stroke="#126760">
          <title>{{ point.sweepId }}: {{ format(point.currentPa) }} {{ fields.points.currentPa.unit }}, {{ format(point.rateHz) }} {{ fields.points.rateHz.unit }}</title>
        </circle>
      </svg>
      <p v-if="result.fit.status === 'ok'">Filled points were included in the fit.</p>
    </template>
  </section>
</template>

<style scoped>
.fi-plot { max-width: 640px; overflow: visible; }
.fi-plot text { fill: currentColor; font-size: 12px; }
</style>
