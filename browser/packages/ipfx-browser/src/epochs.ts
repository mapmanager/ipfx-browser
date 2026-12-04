import type { SampleWindow } from './types.ts'

/** A contiguous constant-current run, with inclusive sample indices. */
interface Epoch extends SampleWindow {
  levelPa: number
  role: EpochRole
}

const tolerancePa = 1e-6

function splitEpochs(current: Float64Array): Epoch[] {
  if (!current.length) return []
  if (current.some(value => !Number.isFinite(value))) {
    throw new RangeError('Epoch inference requires finite current samples in pA.')
  }
  const baseline = current[0]
  const epochs: Epoch[] = []
  let start = 0
  for (let index = 1; index <= current.length; index++) {
    if (index < current.length && Math.abs(current[index] - current[start]) <= tolerancePa) continue
    const levelPa = current[start]
    epochs.push({ start, end: index - 1, levelPa,
      role: Math.abs(levelPa - baseline) <= tolerancePa ? 'baseline' : 'unknown' })
    start = index
  }
  return epochs
}

function bracketedSteps(epochs: Epoch[]) {
  return epochs.filter((epoch, index) => epoch.role !== 'baseline' &&
    epoch.end > epoch.start && epochs[index - 1]?.role === 'baseline' && epochs[index + 1]?.role === 'baseline')
}

/** A recording-level command window. Levels are measured separately per sweep. */
export type EpochRole = 'baseline' | 'stim' | 'seal_test' | 'unknown'
export type RecordingEpoch = SampleWindow & { role: EpochRole }

/**
 * Infer a shared square-step protocol from all usable command traces.
 * Flat traces contribute their holding level inside windows observed elsewhere.
 * Commands in pA must share a sample clock and count. Windows are inclusive.
 * Conflicting boundaries and tied roles require review.
 */
export function proposeRecordingEpochs(currents: Iterable<Float64Array>): RecordingEpoch[] {
  const traces = Array.from(currents, splitEpochs).filter(epochs => epochs.length)
  const referenceEnd = traces[0]?.at(-1)?.end
  if (referenceEnd === undefined || traces.some(epochs => epochs.at(-1)?.end !== referenceEnd)) return []
  const steps = new Map<string, SampleWindow>()
  for (const epochs of traces) {
    for (const epoch of bracketedSteps(epochs)) {
      steps.set(`${epoch.start}:${epoch.end}`, { start: epoch.start, end: epoch.end })
    }
  }
  const windows = [...steps.values()].sort((a, b) => a.start - b.start)
  const evidence = windows.map((window, index) => {
    const levels = traces.flatMap(epochs => {
      const covering = epochs.find(epoch => epoch.start <= window.start && epoch.end >= window.end)
      return covering ? [covering.levelPa - epochs[0].levelPa] : []
    })
    let min = Infinity
    let max = -Infinity
    for (const level of levels) { min = Math.min(min, level); max = Math.max(max, level) }
    const overlaps = windows.some((other, i) => i !== index && window.start <= other.end && other.start <= window.end)
    return { ...window, min, max, span: max - min, consistent: !overlaps && levels.length === traces.length }
  })
  const ranked = evidence.filter(epoch => epoch.consistent).sort((a, b) =>
    b.span - a.span || (b.end - b.start) - (a.end - a.start))
  const [first, second] = ranked
  // With only one step, its role is unambiguous. With several, amplitude
  // variation distinguishes the stimulus from a fixed prepulse.
  const stim = first && (!second || first.span > second.span + tolerancePa ||
    (first.span <= tolerancePa && second.span <= tolerancePa &&
      first.end - first.start > second.end - second.start)) ? first : undefined
  const seals = ranked.filter(epoch => stim && epoch !== stim &&
    epoch.span <= tolerancePa && epoch.max < -tolerancePa)
  const candidates: RecordingEpoch[] = evidence.map(epoch => ({
    start: epoch.start, end: epoch.end,
    role: epoch === stim ? 'stim' : seals.length === 1 && epoch === seals[0] ? 'seal_test' : 'unknown',
  }))
  const epochs: RecordingEpoch[] = []
  let nextSample = 0
  function addGap(end: number) {
    if (end < nextSample) return
    const baseline = traces.every(runs => runs.some(run =>
      run.role === 'baseline' && run.start <= nextSample && run.end >= end))
    epochs.push({ start: nextSample, end, role: baseline ? 'baseline' : 'unknown' })
  }
  for (const candidate of candidates) {
    addGap(candidate.start - 1)
    epochs.push(candidate)
    nextSample = Math.max(nextSample, candidate.end + 1)
  }
  addGap(referenceEnd)
  return epochs
}
