import { analysisWheelFilename, createAnalysisSession, summarizeBatch } from 'ipfx-browser'

const output = document.querySelector('output')!
const wheel = new URL(import.meta.env.BASE_URL + analysisWheelFilename, document.baseURI)
const session = createAnalysisSession(wheel)

try {
  const batch = await session.analyzeBatch([{
    id: 'flat',
    load: () => ({
      timeSeconds: Float64Array.from({ length: 2000 }, (_, index) => index / 10_000),
      voltageMv: new Float64Array(2000).fill(-65),
    }),
    options: { settings: { detection: { filter: { mode: 'off' } } } },
  }])
  const sweep = batch.get('flat')
  if (sweep?.status !== 'ok') throw new Error(sweep?.error ?? 'Sweep result is missing')
  const summary = summarizeBatch(batch)
  if (summary.successfulSweeps !== 1 || summary.spikes.length !== 0) {
    throw new Error('Unexpected batch summary')
  }
  output.value = 'Packed IPFX Browser passed'
} catch (error) {
  output.value = String(error)
  throw error
} finally {
  session.dispose()
}
