import { analysisWheelVersion } from './wheel.ts'
import { loadPyodide, version } from 'pyodide'
import type { AnalysisResult, WorkerAnalysisRequest, WorkerRequest, WorkerResponse } from './types.ts'

const scope = self as unknown as DedicatedWorkerGlobalScope

/** Install only the pinned runtime's builds and the fork's pure-Python wheel. */
async function initialize(wheelUrl: string) {
  const python = await loadPyodide({ indexURL: `https://cdn.jsdelivr.net/pyodide/v${version}/full/` })
  scope.postMessage({ stage: 'loading-packages' } satisfies WorkerResponse)
  await python.loadPackage(['numpy', 'pandas', 'scipy', wheelUrl])
  scope.postMessage({ stage: 'checking-ipfx' } satisfies WorkerResponse)
  const installed = python.runPython('from ipfx import __version__\n__version__')
  if (installed !== analysisWheelVersion) {
    throw new Error(`Expected IPFX analysis wheel ${analysisWheelVersion}, received ${installed}.`)
  }
  python.runPython('from ipfx_browser_bridge import analyze')
  return python
}

let runtime: Awaited<ReturnType<typeof initialize>> | undefined
let queue = Promise.resolve()

function run({ id, sweep, context }: WorkerAnalysisRequest): void {
  let response: WorkerResponse
  try {
    if (!runtime) throw new Error('IPFX is not ready.')
    const python = runtime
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
  queue = queue.then(async () => {
    if ('id' in data) {
      run(data)
      return
    }
    try {
      runtime ??= await initialize(data.wheelUrl)
      scope.postMessage({ stage: 'ready' } satisfies WorkerResponse)
    } catch (error) {
      scope.postMessage({
        stage: 'failed', error: error instanceof Error ? error.message : String(error),
      } satisfies WorkerResponse)
    }
  })
}
