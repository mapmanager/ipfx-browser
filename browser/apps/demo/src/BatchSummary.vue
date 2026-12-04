<script setup lang="ts">
import { computed } from 'vue'
import { analysisResultMetadata, type BatchSummary } from 'ipfx-browser'

const props = defineProps<{ summary: BatchSummary; active: string }>()
const emit = defineEmits<{ select: [sweepId: string] }>()
const fields = analysisResultMetadata
const columns = computed(() => [...new Set(props.summary.spikes.flatMap(row => Object.keys(row.features)))])
</script>

<template>
  <section aria-label="Recording summary">
    <h2>Recording summary</h2>
    <p>{{ summary.successfulSweeps }} successful sweeps · {{ summary.failedSweeps }} failed · {{ summary.totalSpikes }} detected spikes</p>
    <div class="table-scroll" tabindex="0" aria-label="Sweep summary scroll area">
      <table aria-label="Sweep summary">
        <thead><tr>
          <th scope="col">Sweep</th><th scope="col">Spikes</th>
          <th scope="col" :title="fields.train.avg_rate.description">{{ fields.train.avg_rate.label }} ({{ fields.train.avg_rate.unit }})</th>
          <th scope="col">Sweep QC</th>
          <th v-for="(field, key) in fields.passives" :key="key" scope="col" :title="field.description">
            {{ field.label }}<template v-if="field.unit && field.unit !== '1'"> ({{ field.unit }})</template>
          </th>
        </tr></thead>
        <tbody><tr v-for="row in summary.sweeps" :key="row.sweepId">
          <th scope="row"><button type="button" :aria-current="row.sweepId === active ? 'true' : undefined"
            @click="emit('select', row.sweepId)">{{ row.sweepId }}</button></th>
          <td v-if="row.status === 'error'" colspan="6">{{ row.error }}</td>
          <template v-else>
            <td>{{ row.spikeCount }}</td>
            <td :title="row.train.status === 'unavailable' ? row.train.reason : undefined">
              {{ row.train.status === 'ok' ? row.train.value.avg_rate ?? '—' : '—' }}
            </td>
            <td :title="row.qc.status === 'ok' ? row.qc.value.reasons.join('; ') : row.qc.reason">
              {{ row.qc.status === 'ok' ? (row.qc.value.passed ? 'Passed' : 'Failed') : 'Unavailable' }}
            </td>
            <td v-for="(_, key) in fields.passives" :key="key"
              :title="row.passives.status === 'ok' ? row.passives.value.issues[key] : row.passives.reason">
              {{ row.passives.status === 'ok' ? row.passives.value.values[key] ?? '—' : '—' }}
            </td>
          </template>
        </tr></tbody>
      </table>
    </div>
    <details>
      <summary>All detected spikes ({{ summary.totalSpikes }})</summary>
      <p v-if="!summary.spikes.length">No spikes were detected in the successful sweeps.</p>
      <div v-else class="table-scroll" tabindex="0" aria-label="All detected spikes scroll area">
        <table aria-label="All detected spikes">
          <thead><tr>
            <th scope="col">Sweep</th><th scope="col">Spike index (within sweep)</th><th scope="col">Epoch</th>
            <th v-for="key in columns" :key="key" scope="col" :title="fields.spikes[key]?.description">
              {{ fields.spikes[key]?.label ?? key }}<template v-if="fields.spikes[key]?.unit"> ({{ fields.spikes[key]?.unit }})</template>
            </th>
          </tr></thead>
          <tbody><tr v-for="row in summary.spikes" :key="JSON.stringify([row.sweepId, row.spikeIndex])">
            <td>{{ row.sweepId }}</td><td>{{ row.spikeIndex }}</td><td>{{ row.epochRole }}</td>
            <td v-for="key in columns" :key="key">{{ row.features[key] ?? '—' }}</td>
          </tr></tbody>
        </table>
      </div>
    </details>
  </section>
</template>
