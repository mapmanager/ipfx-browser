import type { Measurement } from './types.ts'

/** One measured firing rate from a square current step. */
export interface FiPoint {
  sweepId: string
  currentPa: number
  rateHz: number
}

export interface FiOptions {
  /** Inclusive fit bounds in pA. These bounds do not limit rheobase. */
  fitRangePa?: { min: number; max: number }
}

export interface FiFit {
  slopeHzPerPa: number
  interceptHz: number
  sweepIds: string[]
}

export interface FiResult {
  points: FiPoint[]
  rheobasePa: number | null
  rheobaseSweepId: string | null
  fit: Measurement<FiFit>
}

/** Summarize long-square steps using Allen observed rheobase and an OLS fit with intercept. */
export function analyzeFi(input: readonly FiPoint[], options: FiOptions = {}): FiResult {
  const range = options.fitRangePa
  if (range && (!Number.isFinite(range.min) || !Number.isFinite(range.max) || range.min > range.max)) {
    throw new RangeError('f–I fit range must have finite, ordered bounds.')
  }
  const ids = new Set<string>()
  const points = input.map(point => {
    if (!Number.isFinite(point.currentPa) || !Number.isFinite(point.rateHz) || point.rateHz < 0) {
      throw new RangeError(`Sweep ${point.sweepId} must have a finite current and a finite nonnegative rate.`)
    }
    if (ids.has(point.sweepId)) throw new Error(`Duplicate f–I sweep ID: ${point.sweepId}.`)
    ids.add(point.sweepId)
    return { ...point }
  }).sort((a, b) => a.currentPa - b.currentPa)

  const spiking = points.filter(point => point.rateHz > 0)
  const rheobase = spiking.find(point => point.currentPa > 0)
  const fitted = range
    ? spiking.filter(point => point.currentPa >= range.min && point.currentPa <= range.max)
    : spiking
  const summary = {
    points,
    rheobasePa: rheobase?.currentPa ?? null,
    rheobaseSweepId: rheobase?.sweepId ?? null,
  }
  if (fitted.length < 2 || fitted[0].currentPa === fitted.at(-1)?.currentPa) {
    return { ...summary, fit: { status: 'unavailable', reason: 'The fit requires spiking sweeps at two distinct currents.' } }
  }
  const meanCurrent = fitted.reduce((sum, point) => sum + point.currentPa, 0) / fitted.length
  const meanRate = fitted.reduce((sum, point) => sum + point.rateHz, 0) / fitted.length
  let covariance = 0
  let variance = 0
  for (const point of fitted) {
    const delta = point.currentPa - meanCurrent
    covariance += delta * (point.rateHz - meanRate)
    variance += delta * delta
  }
  const slopeHzPerPa = covariance / variance
  const interceptHz = meanRate - slopeHzPerPa * meanCurrent
  if (!Number.isFinite(slopeHzPerPa) || !Number.isFinite(interceptHz)) {
    return { ...summary, fit: { status: 'unavailable', reason: 'The fit did not produce finite coefficients.' } }
  }
  return { ...summary, fit: {
    status: 'ok', value: { slopeHzPerPa, interceptHz, sweepIds: fitted.map(point => point.sweepId) },
  } }
}
