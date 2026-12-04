import assert from 'node:assert/strict'
import { test } from 'node:test'
import { analyzeFi } from '../packages/ipfx-browser/src/index.ts'

const points = [
  { sweepId: 'c', currentPa: 100, rateHz: 20 },
  { sweepId: 'zero', currentPa: 0, rateHz: 4 },
  { sweepId: 'a', currentPa: 25, rateHz: 0 },
  { sweepId: 'b', currentPa: 50, rateHz: 12 },
]

test('uses positive steps for rheobase and all spiking steps for the default Allen fit', () => {
  const result = analyzeFi(points)
  assert.equal(result.rheobasePa, 50)
  assert.equal(result.rheobaseSweepId, 'b')
  assert.deepEqual(result.points.map(point => point.sweepId), ['zero', 'a', 'b', 'c'])
  assert.equal(result.fit.status, 'ok')
  assert.deepEqual(result.fit.value.sweepIds, ['zero', 'b', 'c'])
  assert.equal(result.fit.value.slopeHzPerPa, 0.16)
  assert.equal(result.fit.value.interceptHz, 4)
})

test('applies the optional range only to the fit and requires distinct currents', () => {
  const ranged = analyzeFi(points, { fitRangePa: { min: 100, max: 100 } })
  assert.equal(ranged.rheobasePa, 50)
  assert.equal(ranged.fit.status, 'unavailable')
  assert.equal(analyzeFi([points[1], points[2]]).rheobasePa, null)
  assert.equal(analyzeFi([points[0], { ...points[0], sweepId: 'repeat' }]).fit.status, 'unavailable')
})

test('keeps a negative slope and rejects invalid points or ranges', () => {
  const falling = analyzeFi([{ ...points[0], rateHz: 2 }, points[3]])
  assert.equal(falling.fit.status, 'ok')
  assert.equal(falling.fit.value.slopeHzPerPa, -0.2)
  assert.throws(() => analyzeFi([points[0], points[0]]), /Duplicate/)
  assert.throws(() => analyzeFi([{ ...points[0], rateHz: NaN }]), /finite/)
  assert.throws(() => analyzeFi(points, { fitRangePa: { min: 2, max: 1 } }), /ordered/)
})
