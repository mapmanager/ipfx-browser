import assert from 'node:assert/strict'
import { test } from 'node:test'
import { settingsSchema, summarizeBatch, type AnalysisResult, type BatchResult } from '../packages/ipfx-browser/src/index.ts'

test('summarizes sweeps and preserves spike ownership, zero rates, and unknown epochs', () => {
  const unavailable = { status: 'unavailable', reason: 'Not measured' } as const
  const result: AnalysisResult = {
    spikes: [{ threshold_index: 5 }, { threshold_index: 12 }],
    train: unavailable, qc: unavailable, passives: unavailable,
    provenance: {
      stimulus: { start: 5, end: 10 }, sealTest: null, filterKhz: null,
      ipfxVersion: 'test', pyodideVersion: 'test', settings: settingsSchema.parse({}), qcCriteria: {},
    },
  }
  const batch = new Map<string, BatchResult>([
    ['sweep-a', { status: 'ok', result }],
    ['sweep-b', { status: 'ok', result: { ...result, spikes: [], train: { status: 'ok', value: { avg_rate: 0 } } } }],
    ['sweep-c', { status: 'error', error: 'Read failed' }],
  ])
  const summary = summarizeBatch(batch)
  assert.equal(summary.successfulSweeps, 2)
  assert.equal(summary.failedSweeps, 1)
  assert.equal(summary.totalSpikes, 2)
  assert.deepEqual(summary.spikes.map(({ sweepId, spikeIndex, epochRole }) => [sweepId, spikeIndex, epochRole]),
    [['sweep-a', 0, 'stim'], ['sweep-a', 1, 'unknown']])
  assert.deepEqual(summary.sweeps[1]?.status === 'ok' && summary.sweeps[1].train, { status: 'ok', value: { avg_rate: 0 } })
  assert.deepEqual(summary.sweeps[2], { sweepId: 'sweep-c', status: 'error', error: 'Read failed' })
  const annotated = summarizeBatch(batch, { epochsBySweep: new Map([
    ['sweep-a', [{ start: 0, end: 6, role: 'baseline' }, { start: 5, end: 10, role: 'stim' }]],
  ]) })
  assert.equal(annotated.spikes[0]?.epochRole, 'unknown')
})
