import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import type { AnalysisResult } from 'ipfx-browser'
const wheelMetadata: { version: string } = JSON.parse(
  readFileSync(new URL('../analysis-wheel.json', import.meta.url), 'utf8'),
)

test('a local NWB at a deployed subpath matches native IPFX', async ({ page, request }) => {
  const dir = mkdtempSync(join(tmpdir(), 'ipfx-browser-test-'))
  try {
    execFileSync('python3', ['tests/make_fixture.py', dir])
    const desktop: AnalysisResult = JSON.parse(readFileSync(join(dir, 'reference.json'), 'utf8'))
    await page.goto('./')
    const wheel = await request.get(`./ipfx_analysis-${wheelMetadata.version}-py3-none-any.whl`)
    expect(wheel.ok()).toBe(true)
    expect((await wheel.body()).subarray(0, 2).toString()).toBe('PK')
    await page.getByLabel('Local NWB file').setInputFiles(join(dir, 'sweep.nwb'))
    await expect(page.getByLabel('Detection filter')).toHaveValue('off')
    await page.getByRole('button', { name: 'Analyze sweep' }).click()
    await expect(page.getByRole('heading', { name: '2 detected spikes' })).toBeVisible({ timeout: 60_000 })
    const peakIndexes = await page.locator('tbody tr').evaluateAll((rows) => {
      const columns = [...document.querySelectorAll('thead th')].map(cell => cell.textContent)
      return rows.map(row => Number(row.children[columns.indexOf('peak_index')].textContent))
    })
    expect(peakIndexes).toEqual(desktop.spikes.map(spike => spike.peak_index))
    for (const [name, key] of [['Spike train', 'train'], ['Sweep QC', 'qc'], ['Seal-test passives', 'passives']] as const) {
      const actual: unknown = JSON.parse(await page.locator('details').filter({ has: page.getByText(name, { exact: true }) })
        .locator('pre').innerText())
      compare(actual, desktop[key])
    }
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
