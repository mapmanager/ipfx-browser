import { settingsSchema } from './settings.ts'
import type { AnalysisOptions, AnalysisReadiness, AnalysisResult, SampleWindow, Sweep, WorkerRequest, WorkerResponse } from './types.ts'

export { analysisWheelFilename, analysisWheelVersion } from './wheel.ts'
export { analyzeFi } from './fi.ts'
export { summarizeBatch } from './batch-summary.ts'
export type { BatchSummary, BatchSpike, SweepSummary } from './batch-summary.ts'
export { analysisResultMetadata, type ResultFieldMetadata } from './result-metadata.ts'
export type { FiFit, FiOptions, FiPoint, FiResult } from './fi.ts'
export { proposeRecordingEpochs } from './epochs.ts'
export type { EpochRole, RecordingEpoch } from './epochs.ts'
export { settingsSchema } from './settings.ts'
export type { AnalysisSettings, ResolvedSettings } from './settings.ts'
export type { AnalysisOptions, AnalysisReadiness, AnalysisResult, Measurement, PassiveName, SampleWindow, Spike, Sweep } from './types.ts'

/** A lazy sweep request. Load one sweep at a time to bound memory use. */
export interface BatchSweep {
  id: string
  load(): Sweep | Promise<Sweep>
  options?: AnalysisOptions
}

export type BatchResult =
  | { status: 'ok'; result: AnalysisResult }
  | { status: 'error'; error: string }

export interface BatchOptions {
  /** Common settings and sample windows; individual requests can override them. */
  defaults?: AnalysisOptions
  onProgress?(progress: { id: string; completed: number; total: number }): void
}

/** A reusable, lazy Pyodide worker. Call dispose when the owning view is destroyed. */
export interface AnalysisSession {
  /** Start or join initialization. A call after failure starts a fresh attempt. */
  prepare(): Promise<void>
  /** Receive the current startup state immediately, then updates until unsubscribed. */
  subscribeReadiness(listener: (state: AnalysisReadiness) => void): () => void
  /** Analyze one sweep. Caller-owned arrays remain usable. Calls on one session run serially. */
  analyze(sweep: Sweep, options?: AnalysisOptions): Promise<AnalysisResult>
  /** Analyze requests in order, collecting successes and errors by unique sweep ID. */
  analyzeBatch(sweeps: readonly BatchSweep[], options?: BatchOptions): Promise<Map<string, BatchResult>>
  /** Stop the worker and reject all pending calls. Safe to call repeatedly. */
  dispose(): void
}

function checkWindow(window: SampleWindow | undefined, length: number, label: string) {
  if (window && (!Number.isInteger(window.start) || !Number.isInteger(window.end) ||
      window.start < 0 || window.end >= length || window.start >= window.end)) {
    throw new RangeError(`${label} must be a valid inclusive sample range.`)
  }
}

function checkSweep(sweep: Sweep, options: AnalysisOptions) {
  const { timeSeconds: t, voltageMv: v, currentPa: i } = sweep
  if (t.length < 2 || v.length !== t.length || (i && i.length !== t.length)) {
    throw new RangeError('Time, voltage, and any current must have matching lengths of at least two.')
  }
  for (let sample = 0; sample < t.length; sample++) {
    if (!Number.isFinite(t[sample]) || !Number.isFinite(v[sample]) || (i && !Number.isFinite(i[sample]))) {
      throw new RangeError(`Nonfinite value at sample ${sample}.`)
    }
    if (sample && t[sample] <= t[sample - 1]) throw new RangeError('Time must increase strictly.')
  }
  checkWindow(options.stimulus, t.length, 'Stimulus')
  checkWindow(options.sealTest, t.length, 'Seal test')
  if (options.sweepNumber !== undefined && (!Number.isSafeInteger(options.sweepNumber) || options.sweepNumber < 0)) {
    throw new RangeError('Sweep number must be a nonnegative safe integer.')
  }
}

interface PendingAnalysis {
  resolve: (result: AnalysisResult) => void
  reject: (error: Error) => void
}

/**
 * Create a session for a hosted IPFX analysis wheel. Resolve relative URLs against
 * the embedding page. Use a versioned, same-origin URL for static deployments.
 */
export function createAnalysisSession(wheelUrl: string | URL): AnalysisSession {
  const url = new URL(wheelUrl, document.baseURI).href
  let worker: Worker | undefined
  let disposed = false
  let nextId = 0
  const pending = new Map<number, PendingAnalysis>()
  const listeners = new Set<(state: AnalysisReadiness) => void>()
  let readiness: AnalysisReadiness = { stage: 'idle' }
  let preparation: Promise<void> | undefined
  let startup: { resolve(): void; reject(error: Error): void } | undefined

  function notify(listener: (state: AnalysisReadiness) => void) {
    try {
      listener(readiness)
    } catch (error) {
      console.error('IPFX readiness listener failed.', error)
    }
  }

  function setReadiness(state: AnalysisReadiness) {
    readiness = state
    for (const listener of listeners) notify(listener)
  }

  function stop(error: Error) {
    worker?.terminate()
    worker = undefined
    preparation = undefined
    startup?.reject(error)
    startup = undefined
    for (const job of pending.values()) job.reject(error)
    pending.clear()
    setReadiness(disposed ? { stage: 'disposed' } : { stage: 'failed', error: error.message })
  }

  function start() {
    const instance = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
    instance.onmessage = ({ data }: MessageEvent<WorkerResponse>) => {
      if (worker !== instance) return
      if ('stage' in data) {
        if (data.stage === 'failed') {
          stop(new Error(data.error))
        } else {
          if (data.stage === 'ready') {
            startup?.resolve()
            startup = undefined
          }
          setReadiness(data)
        }
        return
      }
      const job = pending.get(data.id)
      if (!job) return
      pending.delete(data.id)
      if ('error' in data) job.reject(new Error(data.error))
      else job.resolve(data.result)
    }
    instance.onerror = (event) => {
      if (worker === instance) stop(new Error(event.message || 'IPFX worker failed.'))
    }
    instance.onmessageerror = () => {
      if (worker === instance) stop(new Error('Could not read the IPFX worker response.'))
    }
    return instance
  }

  const session: AnalysisSession = {
    prepare() {
      if (disposed) return Promise.reject(new Error('The IPFX analysis session has been disposed.'))
      if (preparation) return preparation
      const attempt = new Promise<void>((resolve, reject) => { startup = { resolve, reject } })
      preparation = attempt
      setReadiness({ stage: 'starting-python' })
      if (disposed) return attempt
      try {
        worker = start()
        worker.postMessage({ wheelUrl: url } satisfies WorkerRequest)
      } catch (error) {
        stop(error instanceof Error ? error : new Error(String(error)))
      }
      return attempt
    },
    subscribeReadiness(listener) {
      if (!disposed) listeners.add(listener)
      notify(listener)
      return () => { listeners.delete(listener) }
    },
    async analyze(sweep, options = {}) {
      if (disposed) throw new Error('The IPFX analysis session has been disposed.')
      checkSweep(sweep, options)
      const settings = settingsSchema.parse(options.settings ?? {})
      const id = nextId++
      const request: WorkerRequest = {
        id, sweep,
        context: {
          hasCurrent: sweep.currentPa !== undefined, settings, sweepNumber: options.sweepNumber ?? 0,
          stimulus: options.stimulus, sealTest: options.sealTest,
        },
      }
      await session.prepare()
      const activeWorker = worker
      if (!activeWorker) throw new Error('The IPFX worker is unavailable.')
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject })
        try {
          activeWorker.postMessage(request)
        } catch (error) {
          pending.delete(id)
          reject(error)
        }
      })
    },
    async analyzeBatch(sweeps, options = {}) {
      if (new Set(sweeps.map(sweep => sweep.id)).size !== sweeps.length) {
        throw new Error('Batch sweep IDs must be unique.')
      }
      const results = new Map<string, BatchResult>()
      for (const request of sweeps) {
        if (disposed) throw new Error('The IPFX analysis session has been disposed.')
        try {
          const sweep = await request.load()
          const result = await session.analyze(sweep, { ...options.defaults, ...request.options })
          results.set(request.id, { status: 'ok', result })
        } catch (error) {
          if (disposed || readiness.stage === 'failed') throw error
          results.set(request.id, { status: 'error', error: error instanceof Error ? error.message : String(error) })
        }
        options.onProgress?.({ id: request.id, completed: results.size, total: sweeps.length })
      }
      return results
    },
    dispose() {
      if (disposed) return
      disposed = true
      stop(new Error('The IPFX analysis session has been disposed.'))
      listeners.clear()
    },
  }
  return session
}
