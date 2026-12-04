import type { EpochRole, RecordingEpoch } from './epochs.ts'
import type { BatchResult } from './index.ts'
import type { AnalysisResult, Spike } from './types.ts'

export type SweepSummary =
  | { sweepId: string; status: 'error'; error: string }
  | ({
    sweepId: string
    status: 'ok'
    spikeCount: number
  } & Pick<AnalysisResult, 'train' | 'qc' | 'passives'>)

export interface BatchSpike {
  sweepId: string
  /** Zero-based position in the sweep's spike results. */
  spikeIndex: number
  epochRole: EpochRole
  features: Spike
}

export interface BatchSummary {
  successfulSweeps: number
  failedSweeps: number
  totalSpikes: number
  sweeps: SweepSummary[]
  spikes: BatchSpike[]
}

/** Summarize completed results without running analysis again. */
export function summarizeBatch(
  batch: ReadonlyMap<string, BatchResult>,
  options: { epochsBySweep?: ReadonlyMap<string, readonly RecordingEpoch[]> } = {},
): BatchSummary {
  const sweeps: SweepSummary[] = []
  const spikes: BatchSpike[] = []
  let successfulSweeps = 0
  for (const [sweepId, entry] of batch) {
    if (entry.status === 'error') {
      sweeps.push({ sweepId, ...entry })
      continue
    }
    const result = entry.result
    successfulSweeps++
    sweeps.push({
      sweepId, status: 'ok', spikeCount: result.spikes.length,
      train: result.train, qc: result.qc, passives: result.passives,
    })
    const { stimulus, sealTest } = result.provenance
    const epochs: readonly RecordingEpoch[] = options.epochsBySweep?.get(sweepId) ?? [
      ...(stimulus ? [{ ...stimulus, role: 'stim' as const }] : []),
      ...(sealTest ? [{ ...sealTest, role: 'seal_test' as const }] : []),
    ]
    result.spikes.forEach((features, spikeIndex) => {
      const index = features.threshold_index
      const matches = typeof index === 'number' && Number.isInteger(index)
        ? epochs.filter(epoch => index >= epoch.start && index <= epoch.end)
        : []
      spikes.push({ sweepId, spikeIndex, epochRole: matches.length === 1 ? matches[0].role : 'unknown', features })
    })
  }
  return { successfulSweeps, failedSweeps: sweeps.length - successfulSweeps, totalSpikes: spikes.length, sweeps, spikes }
}
