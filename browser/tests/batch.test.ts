import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createAnalysisSession } from '../packages/ipfx-browser/src/index.ts'
import type { WorkerRequest } from '../packages/ipfx-browser/src/types.ts'

test('batch loads serially, applies windows, and keeps per-sweep failures', async (t) => {
  const order: string[] = []
  let starts = 0
  class TestWorker {
    onmessage?: (event: unknown) => void
    postMessage(request: WorkerRequest) {
      if ('wheelUrl' in request) {
        const stage = ++starts === 1 ? 'failed' : 'ready'
        queueMicrotask(() => this.onmessage?.({ data: { stage, error: 'example startup failure' } }))
        return
      }
      order.push(`worker:${request.context.stimulus?.start}`)
      queueMicrotask(() => this.onmessage?.({ data: { id: request.id, result: { spikes: [] } } }))
    }
    terminate() {}
  }
  const globals = globalThis as unknown as { document?: unknown; Worker?: unknown }
  const previousDocument = globals.document
  const previousWorker = globals.Worker
  globals.document = { baseURI: 'https://example.test/' }
  globals.Worker = TestWorker
  t.after(() => {
    if (previousDocument === undefined) delete globals.document
    else globals.document = previousDocument
    if (previousWorker === undefined) delete globals.Worker
    else globals.Worker = previousWorker
  })
  const sweep = {
    timeSeconds: Float64Array.of(0, 1, 2, 3),
    voltageMv: Float64Array.of(-70, -70, -70, -70),
    currentPa: Float64Array.of(0, 0, 0, 0),
  }
  const session = createAnalysisSession('test.whl')
  try {
    const stages: string[] = []
    const unsubscribe = session.subscribeReadiness(state => stages.push(state.stage))
    assert.equal(starts, 0)
    const failed = session.prepare()
    assert.equal(session.prepare(), failed)
    await assert.rejects(failed, /example startup failure/)
    await session.prepare()
    assert.deepEqual(stages, ['idle', 'starting-python', 'failed', 'starting-python', 'ready'])
    unsubscribe()
    const results = await session.analyzeBatch([
      { id: 'zero', load() { order.push('load:zero'); return sweep } },
      { id: 'broken', load() { throw new Error('cannot decode') } },
      { id: 'override', load() { order.push('load:override'); return sweep },
        options: { stimulus: { start: 2, end: 3 } } },
    ], {
      defaults: { stimulus: { start: 1, end: 2 } },
      onProgress: ({ id }) => order.push(`done:${id}`),
    })
    assert.deepEqual(order, ['load:zero', 'worker:1', 'done:zero', 'done:broken',
      'load:override', 'worker:2', 'done:override'])
    assert.equal(starts, 2)
    assert.equal(results.get('zero')?.status, 'ok')
    assert.deepEqual(results.get('broken'), { status: 'error', error: 'cannot decode' })
  } finally {
    session.dispose()
  }
})
