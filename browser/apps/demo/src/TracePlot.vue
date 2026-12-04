<script setup lang="ts">
import { computed } from 'vue'
import type { Spike, Sweep } from 'ipfx-browser'

const props = defineProps<{ sweep: Sweep; spikes: Spike[] }>()
const plot = computed(() => {
  const { timeSeconds: t, voltageMv: v } = props.sweep
  if (!t.length) return null
  let low = Infinity
  let high = -Infinity
  for (const voltage of v) { low = Math.min(low, voltage); high = Math.max(high, voltage) }
  const x = (time: number) => 60 + 710 * (time - t[0]) / (t[t.length - 1] - t[0] || 1)
  const y = (voltage: number) => 190 - 165 * (voltage - low) / (high - low || 1)
  const points: string[] = []
  const stride = Math.max(1, Math.ceil(v.length / 1400))
  // Preserve brief action potentials in downsampled renderings using extrema.
  for (let start = 0; start < v.length; start += stride) {
    let min = start
    let max = start
    for (let j = start + 1; j < Math.min(v.length, start + stride); j++) {
      if (v[j] < v[min]) min = j
      if (v[j] > v[max]) max = j
    }
    for (const j of min === max ? [min] : [Math.min(min, max), Math.max(min, max)]) {
      points.push(`${x(t[j])},${y(v[j])}`)
    }
  }
  const peaks = props.spikes.flatMap(spike =>
    typeof spike.peak_t === 'number' && typeof spike.peak_v === 'number'
      ? [{ x: x(spike.peak_t), y: y(spike.peak_v) }] : [])
  return { points: points.join(' '), peaks, low, high, end: t[t.length - 1] }
})
</script>

<template>
  <svg v-if="plot" viewBox="0 0 800 230" role="img" aria-label="Voltage over time with detected spike peaks">
    <path d="M60 25 V190 H770" fill="none" stroke="#8d9da0" />
    <polyline :points="plot.points" fill="none" stroke="#126760" stroke-width="1.3" />
    <circle v-for="(peak, index) in plot.peaks" :key="index" :cx="peak.x" :cy="peak.y" r="4" fill="#c14437" />
    <g font-size="13" fill="currentColor">
      <text x="52" y="29" text-anchor="end">{{ plot.high.toFixed(0) }}</text>
      <text x="52" y="193" text-anchor="end">{{ plot.low.toFixed(0) }}</text>
      <text x="8" y="110">mV</text>
      <text x="60" y="210">0</text>
      <text x="770" y="210" text-anchor="end">{{ plot.end.toFixed(3) }} s</text>
    </g>
  </svg>
</template>
