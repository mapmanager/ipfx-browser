<script setup lang="ts">
import type { ResultFieldMetadata } from 'ipfx-browser'

defineProps<{
  values: Readonly<Record<string, number | null>>
  fields: Readonly<Record<string, ResultFieldMetadata | undefined>>
  issues?: Readonly<Record<string, string | undefined>>
}>()
</script>

<template>
  <table class="result-fields">
    <thead><tr><th scope="col">Measurement</th><th scope="col">Value</th><th scope="col">Units</th><th scope="col">Definition</th></tr></thead>
    <tbody>
      <tr v-for="(value, key) in values" :key="key">
        <th scope="row">{{ fields[key]?.label ?? key }}</th>
        <td>{{ value ?? '—' }}</td>
        <td>{{ fields[key]?.unit ?? '' }}</td>
        <td>{{ fields[key]?.description }}<small v-if="issues?.[key]">{{ issues[key] }}</small></td>
      </tr>
    </tbody>
  </table>
</template>

<style scoped>
.result-fields { width: 100%; margin: .35rem 0; }
.result-fields :is(th, td) { white-space: normal; vertical-align: top; }
.result-fields th[scope="row"] { position: static; }
small { display: block; }
</style>
