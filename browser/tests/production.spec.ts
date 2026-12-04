import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { analysisResultMetadata, type AnalysisResult } from '../packages/ipfx-browser/src/index.ts'
import { analysisWheelFilename } from '../packages/ipfx-browser/src/wheel.ts'

function progress(message: string) {
  console.log(`[IPFX parity] ${message}`)
}

async function waitForAnalysis(page: Page, sweepCount: number) {
  const target = `Analyzed ${sweepCount} of ${sweepCount} sweeps.`
  const status = page.getByRole('status')
  let previous = ''
  let lastLogged = 0
  await expect.poll(async () => {
    const current = (await status.allTextContents()).join(' ').trim()
    if (current && (current !== previous || Date.now() - lastLogged >= 5_000)) {
      progress(current)
      lastLogged = Date.now()
      previous = current
    }
    return current
  }, { message: 'Wait for analysis completion', intervals: [250, 500, 1_000], timeout: 60_000 }).toBe(target)
}

async function checkResults(page: Page, native: AnalysisResult) {
  const results = page.getByRole('region', { name: 'Results', exact: true })
  await expect(results.getByRole('heading', { name: `${native.spikes.length} detected spikes` })).toBeVisible()
  if (native.spikes.length) {
    const table = results.getByRole('table', { name: 'Spike features', exact: true })
    const columns = await table.getByRole('columnheader').evaluateAll(headers => headers.map(header => header.getAttribute('data-field')))
    await expect(table.getByRole('columnheader', { name: 'Peak voltage (mV)', exact: true })).toHaveAttribute('title', analysisResultMetadata.spikes.peak_v!.description)
    const peakColumn = columns.indexOf('peak_index')
    expect(peakColumn, 'Spike features table should have a peak_index column').toBeGreaterThanOrEqual(0)
    const peakIndexes = await table.locator(`tbody tr > td:nth-child(${peakColumn + 1})`).allTextContents()
    expect(peakIndexes.map(Number)).toEqual(native.spikes.map(spike => spike.peak_index))
  }
  for (const [name, key] of [['Spike train', 'train'], ['Sweep QC', 'qc'], ['Seal-test passives', 'passives']] as const) {
    const panel = results.locator('details').filter({ has: page.getByText(name, { exact: true }) })
    compare(JSON.parse((await panel.locator('pre').textContent())!), native[key])
  }
}

test('a local NWB at a deployed subpath matches native IPFX', async ({ page, request }) => {
  const dir = mkdtempSync(join(tmpdir(), 'ipfx-browser-test-'))
  try {
    progress('Building the synthetic NWB and native reference.')
    execFileSync('python3', ['tests/make_fixture.py', dir])
    const desktop: AnalysisResult = JSON.parse(readFileSync(join(dir, 'reference.json'), 'utf8'))
    await page.goto('./')
    const wheel = await request.get(`./${analysisWheelFilename}`)
    expect(wheel.ok()).toBe(true)
    expect((await wheel.body()).subarray(0, 2).toString()).toBe('PK')
    await page.getByLabel('Local NWB file').setInputFiles(join(dir, 'sweep.nwb'))
    await expect(page.getByLabel('Detection filter')).toHaveValue('off')
    await expect(page.getByRole('status')).toHaveText(/Starting Python|Loading analysis packages|Checking IPFX|IPFX ready/)
    progress('Starting synthetic sweep analysis.')
    await page.getByRole('button', { name: 'Analyze sweep', exact: true }).click()
    await waitForAnalysis(page, 1)
    await checkResults(page, desktop)
    progress('Synthetic sweep matches native IPFX.')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

/** Preserve categorical results and allow floating-point implementation differences. */
function compare(actual: unknown, expected: unknown): void {
  if (typeof expected === 'number') {
    expect(typeof actual).toBe('number')
    expect(Math.abs((actual as number) - expected)).toBeLessThan(1e-8 + Math.abs(expected) * 1e-6)
  } else if (expected !== null && typeof expected === 'object') {
    expect(Object.keys(actual as object).sort()).toEqual(Object.keys(expected).sort())
    for (const [key, value] of Object.entries(expected)) compare((actual as Record<string, unknown>)[key], value)
  } else {
    expect(actual).toEqual(expected)
  }
}

test('a real CG562 batch matches native analysis on the zero-current and strongest positive sweeps', async ({ page }) => {
  const path = process.env.IPFX_REAL_NWB
  test.skip(!path, 'Set IPFX_REAL_NWB to the CG562 1gadmzr NWB file.')
  const { openNwb } = await import('../apps/demo/src/nwb.ts')
  const { proposeRecordingEpochs } = await import('../packages/ipfx-browser/src/index.ts')
  progress('Reading CG562 and inferring shared windows.')
  const recording = await openNwb(new File([readFileSync(path!)], 'CG562.nwb'))
  try {
    function* commands() {
      for (const entry of recording.sweeps) {
        const trace = recording.read(entry.name)
        if (trace.currentPa) yield trace.currentPa
      }
    }
    const epochs = proposeRecordingEpochs(commands())
    const stimulus = epochs.find(epoch => epoch.role === 'stim')!
    const sealTest = epochs.find(epoch => epoch.role === 'seal_test')!
    expect(stimulus).toMatchObject({ start: 9999, end: 14998 })
    expect(sealTest).toMatchObject({ start: 34999, end: 35998 })
    const refs = recording.sweeps.map(entry => ({
      ...entry, command: recording.read(entry.name).currentPa![stimulus.start],
    }))
    const zero = refs.find(entry => entry.command === 0)!
    const positive = refs.reduce((highest, entry) => highest.command > entry.command ? highest : entry)
    await page.goto('./')
    await page.getByLabel('Local NWB file').setInputFiles(path!)
    await expect(page.getByLabel('Seal-test window').locator('option:checked')).toContainText('-20.0 pA')
    const sweepSelector = page.getByRole('combobox', { name: 'Sweep', exact: true })
    const toolbar = page.getByRole('group', { name: 'Sweep controls' })
    const previous = toolbar.getByRole('button', { name: 'Previous sweep' })
    await expect(previous).toBeDisabled()
    await toolbar.getByRole('button', { name: 'Next sweep' }).click()
    await expect(sweepSelector).toHaveValue(refs[1].name)
    await previous.click()
    await expect(sweepSelector).toHaveValue(refs[0].name)
    const stimulusToggle = toolbar.getByRole('checkbox', { name: 'Stimulus' })
    const stimulusPlot = page.getByLabel('Stimulus current plot', { exact: true })
    await expect(stimulusPlot).toBeVisible()
    await stimulusToggle.uncheck()
    await expect(stimulusPlot).toHaveCount(0)
    await stimulusToggle.check()
    await expect(stimulusPlot).toBeVisible()
    progress(`Starting CG562 batch of ${refs.length} sweeps.`)
    await page.getByRole('button', { name: 'Analyze all sweeps', exact: true }).click()
    await waitForAnalysis(page, refs.length)
    const fi = page.getByRole('region', { name: 'Firing rate versus current' })
    await expect(fi.getByRole('img')).toBeVisible()
    await expect(fi).toContainText(analysisResultMetadata.fi.rheobasePa.label)
    await expect(fi.locator('circle title').filter({ hasText: /: 0 pA,/ })).toHaveCount(1)

    for (const entry of [zero, positive]) {
      progress(`Comparing sweep ${entry.number} (${entry.command} pA) with native IPFX.`)
      const trace = recording.read(entry.name)
      const expected: AnalysisResult = JSON.parse(execFileSync('python3', ['-c', `
import json, sys
sys.path.insert(0, 'tests')
from test_bridge import analyze, request
payload = json.load(sys.stdin)
options = request()
options.update(payload["options"])
options["settings"]["detection"]["filter"] = {"mode": "off"}
print(analyze(*payload["arrays"], json.dumps(options)))
`], {
        input: JSON.stringify({
          arrays: [trace.timeSeconds, trace.voltageMv, trace.currentPa!].map(array => Array.from(array)),
          options: { stimulus, sealTest, sweepNumber: entry.number },
        }),
        encoding: 'utf8',
      }))
      await page.getByRole('combobox', { name: 'Sweep', exact: true }).selectOption(entry.name)
      await checkResults(page, expected)
    }
    progress('Both CG562 reference sweeps match native IPFX.')
  } finally {
    recording.close()
  }
})
