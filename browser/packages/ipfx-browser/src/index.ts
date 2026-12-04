import { settingsSchema } from './settings.ts'
import type { AnalysisOptions, AnalysisResult, SampleWindow, Sweep, WorkerRequest, WorkerResponse } from './types.ts'

export { settingsSchema } from './settings.ts'
export type { AnalysisSettings, ResolvedSettings } from './settings.ts'
export type { AnalysisOptions, AnalysisResult, Measurement, PassiveName, SampleWindow, Spike, Sweep } from './types.ts'

/** A reusable, lazy Pyodide worker. Call dispose when the owning view is destroyed. */
export interface AnalysisSession {
  /** Analyze one sweep. Caller-owned arrays remain usable. Calls on one session run serially. */
  analyze(sweep: Sweep, options?: AnalysisOptions): Promise<AnalysisResult>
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

  function stop(error: Error) {
    worker?.terminate()
    worker = undefined
    for (const job of pending.values()) job.reject(error)
    pending.clear()
  }

  function start() {
    const instance = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
    instance.onmessage = ({ data }: MessageEvent<WorkerResponse>) => {
      const job = pending.get(data.id)
      if (!job) return
      pending.delete(data.id)
      if ('error' in data) job.reject(new Error(data.error))
      else job.resolve(data.result)
    }
    instance.onerror = (event) => stop(new Error(event.message || 'IPFX worker failed.'))
    instance.onmessageerror = () => stop(new Error('Could not read the IPFX worker response.'))
    return instance
  }

  return {
    async analyze(sweep, options = {}) {
      if (disposed) throw new Error('The IPFX analysis session has been disposed.')
      checkSweep(sweep, options)
      const settings = settingsSchema.parse(options.settings ?? {})
      const id = nextId++
      const request: WorkerRequest = {
        id, wheelUrl: url, sweep,
        context: {
          hasCurrent: sweep.currentPa !== undefined, settings, sweepNumber: options.sweepNumber ?? 0,
          stimulus: options.stimulus, sealTest: options.sealTest,
        },
      }
      const activeWorker = worker ??= start()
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
    dispose() {
      disposed = true
      stop(new Error('The IPFX analysis session has been disposed.'))
    },
  }
}
