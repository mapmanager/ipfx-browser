import { loadPyodide, version } from 'pyodide'
import type { AnalysisResult, WorkerRequest, WorkerResponse } from './types.ts'

const scope = self as unknown as DedicatedWorkerGlobalScope

/** Install only the pinned runtime's builds and the fork's pure-Python wheel. */
async function initialize(wheelUrl: string) {
  const python = await loadPyodide({ indexURL: `https://cdn.jsdelivr.net/pyodide/v${version}/full/` })
  await python.loadPackage(['numpy', 'pandas', 'scipy', wheelUrl])
  python.runPython('from ipfx_browser_bridge import analyze')
  return python
}

let runtime: ReturnType<typeof initialize> | undefined
let queue = Promise.resolve()

async function run({ id, wheelUrl, sweep, context }: WorkerRequest): Promise<void> {
  let response: WorkerResponse
  try {
    runtime ??= initialize(wheelUrl).catch(error => {
      runtime = undefined
      throw error
    })
    const python = await runtime
    const analyze = python.globals.get('analyze')
    try {
      const result: AnalysisResult = JSON.parse(analyze(
        sweep.timeSeconds, sweep.voltageMv, sweep.currentPa ?? null, JSON.stringify(context),
      ))
      result.provenance.pyodideVersion = version
      response = { id, result }
    } finally {
      analyze.destroy()
    }
  } catch (error) {
    response = { id, error: error instanceof Error ? error.message : String(error) }
  }
  scope.postMessage(response)
}

scope.onmessage = ({ data }: MessageEvent<WorkerRequest>) => {
  queue = queue.then(() => run(data))
}
