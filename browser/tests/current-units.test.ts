import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isUnscaledPicoampCommand } from '../apps/demo/src/current-units.ts'

test('repairs pA mislabeled as A and preserves calibrated, SI, and ambiguous commands', () => {
  const detect = (peak: number, conversion: number | undefined, offset = 0) =>
    isUnscaledPicoampCommand(Float64Array.of(0, peak, 0), conversion, offset)
  assert.equal(detect(-60, 1), true)
  assert.equal(detect(-60e-12, 1), false)
  assert.equal(detect(-60, 1e-12), false)
  assert.equal(detect(0, 1), false)
  assert.equal(detect(60, undefined), false)
  assert.equal(detect(60, 1, 1), false)
  assert.equal(detect(0.06, 1), false)
})
