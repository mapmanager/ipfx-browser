import type { SampleWindow } from 'ipfx-browser'

/** A contiguous constant-current run, with inclusive sample indices. */
export interface Epoch extends SampleWindow {
  levelPa: number
  role: 'baseline' | 'stim' | 'seal_test' | 'unknown'
}

const tolerancePa = 1e-6

/**
 * Propose roles for a square-step trace. A unique longest bracketed step is the
 * stimulus candidate. A unique earlier negative bracketed step is a seal candidate.
 * The UI allows either role to be cleared or assigned to a different window.
 */
export function proposeEpochs(current: Float64Array): Epoch[] {
  if (!current.length) return []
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
  const candidates = epochs.filter((epoch, index) => epoch.role === 'unknown' &&
    epoch.end > epoch.start && epochs[index - 1]?.role === 'baseline' && epochs[index + 1]?.role === 'baseline')
  const byDuration = [...candidates].sort((a, b) => (b.end - b.start) - (a.end - a.start))
  const [longest, runnerUp] = byDuration
  if (longest && (!runnerUp || longest.end - longest.start > runnerUp.end - runnerUp.start)) {
    longest.role = 'stim'
    const earlierNegative = candidates.filter(epoch => epoch.end < longest.start && epoch.levelPa < baseline)
    if (earlierNegative.length === 1) earlierNegative[0].role = 'seal_test'
  }
  return epochs
}
