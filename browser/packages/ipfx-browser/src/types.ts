import type { AnalysisSettings, ResolvedSettings } from './settings.ts'

/** Inclusive indices into the original sweep. */
export interface SampleWindow { start: number; end: number }

/** Current-clamp samples in seconds, millivolts, and picoamperes. */
export interface Sweep {
  timeSeconds: Float64Array
  voltageMv: Float64Array
  currentPa?: Float64Array
}

/** Per-sweep context. The stimulus window limits spikes and defines the train and QC windows. */
export interface AnalysisOptions {
  stimulus?: SampleWindow
  sealTest?: SampleWindow
  sweepNumber?: number
  settings?: AnalysisSettings
}

/** One analysis may need context that the other analyses do not. */
export type Measurement<T> = { status: 'ok'; value: T } | { status: 'unavailable'; reason: string }

/** Allen column names, with missing or nonfinite cells represented by null. */
export type Spike = Record<string, number | string | boolean | null>

export type PassiveName = 'sagFraction' | 'inputResistanceMOhm' | 'tauSeconds'

/** Result and effective inputs needed to reproduce the analysis. */
export interface AnalysisResult {
  spikes: Spike[]
  train: Measurement<Record<string, number | null>>
  qc: Measurement<{ passed: boolean; reasons: string[]; metrics: Record<string, number | null> }>
  passives: Measurement<{ values: Record<PassiveName, number | null>; issues: Partial<Record<PassiveName, string>> }>
  provenance: {
    ipfxVersion: string
    pyodideVersion: string
    filterKhz: number | null
    settings: ResolvedSettings
    qcCriteria: Record<string, number>
    stimulus: SampleWindow | null
    sealTest: SampleWindow | null
  }
}

/** Startup stage, independent of sweep progress. */
export type StartupStage = 'starting-python' | 'loading-packages' | 'checking-ipfx'

export type AnalysisReadiness =
  | { stage: 'idle' | StartupStage | 'ready' | 'disposed' }
  | { stage: 'failed'; error: string }

export interface WorkerAnalysisRequest {
  id: number
  sweep: Sweep
  context: {
    hasCurrent: boolean
    stimulus?: SampleWindow
    sealTest?: SampleWindow
    sweepNumber: number
    settings: ResolvedSettings
  }
}

export type WorkerRequest = WorkerAnalysisRequest | { wheelUrl: string }

export type WorkerResponse =
  | { id: number; result: AnalysisResult }
  | { id: number; error: string }
  | { stage: StartupStage | 'ready' }
  | { stage: 'failed'; error: string }
