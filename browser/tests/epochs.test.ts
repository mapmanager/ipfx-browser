import assert from 'node:assert/strict'
import { test } from 'node:test'
import { proposeRecordingEpochs } from '../packages/ipfx-browser/src/index.ts'
import { settingsSchema } from '../packages/ipfx-browser/src/settings.ts'

test('finds inclusive square steps relative to a nonzero holding level', () => {
  const roles = proposeRecordingEpochs([Float64Array.of(5, 5, -15, -15, 5, 5, 25, 25, 25, 5)])
  assert.deepEqual(roles.filter(epoch => ['stim', 'seal_test'].includes(epoch.role)), [
    { start: 2, end: 3, role: 'seal_test' },
    { start: 6, end: 8, role: 'stim' },
  ])
})

test('leaves tied or unbracketed windows unassigned', () => {
  const roles = proposeRecordingEpochs([Float64Array.of(0, 1, 1, 0, 2, 2, 0, 3, 3, 3)])
  assert.equal(roles.filter(epoch => epoch.role === 'stim').length, 0)
})

test('settings preserve Allen defaults and reject invalid or unknown values', () => {
  assert.equal(settingsSchema.parse({}).detection.filter.mode, 'default')
  assert.equal(settingsSchema.parse({ detection: { filter: { mode: 'off' } } }).detection.filter.mode, 'off')
  assert.throws(() => settingsSchema.parse({ detection: { filter: { mode: 'custom', cutoffKhz: 0 } } }))
  assert.throws(() => settingsSchema.parse({ qc: { made_up_limit: 1 } }))
})

test('infers shared windows using varied steps and a flat sweep', () => {
  const make = (amplitude: number) => Float64Array.of(0, -5, -5, 0, amplitude, amplitude, amplitude, 0)
  assert.deepEqual(proposeRecordingEpochs([make(-100), make(0), make(25)]).filter(epoch => epoch.role !== 'baseline'), [
    { start: 1, end: 2, role: 'seal_test' },
    { start: 4, end: 6, role: 'stim' },
  ])
  assert.deepEqual(proposeRecordingEpochs([Float64Array.of(0, 0, 0), Float64Array.of(0, 0, 0)]), [{ start: 0, end: 2, role: 'baseline' }])
})

test('does not assign conflicting shared boundaries', () => {
  const first = Float64Array.of(0, 1, 1, 0, 0)
  const second = Float64Array.of(0, 0, 1, 1, 0)
  assert.ok(proposeRecordingEpochs([first, second]).filter(window => window.role !== 'baseline').every(window => window.role === 'unknown'))
})

test('recognizes a fixed negative seal pulse after a varying stimulus', () => {
  const command = (pa: number) => Float64Array.of(0, pa, pa, pa, 0, -20, -20, 0)
  assert.deepEqual(proposeRecordingEpochs([-60, 0, 40].map(command)).filter(epoch => epoch.role !== 'baseline'), [
    { start: 1, end: 3, role: 'stim' },
    { start: 5, end: 6, role: 'seal_test' },
  ])
})

test('returns confirmed baseline windows and rejects nonfinite commands', () => {
  assert.deepEqual(proposeRecordingEpochs([Float64Array.of(0, 0, 20, 20, 0, 0)]), [
    { start: 0, end: 1, role: 'baseline' },
    { start: 2, end: 3, role: 'stim' },
    { start: 4, end: 5, role: 'baseline' },
  ])
  assert.throws(() => proposeRecordingEpochs([Float64Array.of(0, NaN)]), /finite/)
})
