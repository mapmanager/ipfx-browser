import assert from 'node:assert/strict'
import { test } from 'node:test'
import { proposeEpochs } from '../apps/demo/src/epochs.ts'
import { settingsSchema } from '../packages/ipfx-browser/src/settings.ts'

test('finds inclusive square steps relative to a nonzero holding level', () => {
  const roles = proposeEpochs(Float64Array.of(5, 5, -15, -15, 5, 5, 25, 25, 25, 5))
  assert.deepEqual(roles.filter(epoch => ['stim', 'seal_test'].includes(epoch.role)), [
    { start: 2, end: 3, levelPa: -15, role: 'seal_test' },
    { start: 6, end: 8, levelPa: 25, role: 'stim' },
  ])
})

test('leaves tied or unbracketed windows unassigned', () => {
  const roles = proposeEpochs(Float64Array.of(0, 1, 1, 0, 2, 2, 0, 3, 3, 3))
  assert.equal(roles.filter(epoch => epoch.role === 'stim').length, 0)
})

test('settings preserve Allen defaults and reject invalid or unknown values', () => {
  assert.equal(settingsSchema.parse({}).detection.filter.mode, 'default')
  assert.equal(settingsSchema.parse({ detection: { filter: { mode: 'off' } } }).detection.filter.mode, 'off')
  assert.throws(() => settingsSchema.parse({ detection: { filter: { mode: 'custom', cutoffKhz: 0 } } }))
  assert.throws(() => settingsSchema.parse({ qc: { made_up_limit: 1 } }))
})
