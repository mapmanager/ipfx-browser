# IPFX in the browser

A standalone Vue/Vite demo and a reusable TypeScript client for current-clamp
analysis with Allen IPFX. Each analysis session runs Python in one dedicated
Pyodide worker and initializes it on the first request. The demo reads local
NWB files in the browser. Recording data stays in the page and worker, while
Pyodide and its scientific dependencies are downloaded from the versioned
Pyodide CDN. The analysis wheel is served with the site.

## Run on macOS

Use Node.js 22.13 or newer and Python 3.11 or newer.

```zsh
cd /Users/cudmore/Sites/ipfx/browser
npm ci
npm run check
npm test
npm run dev
```

Open the URL printed by Vite. Load a current-clamp NWB, choose a sweep, review
the proposed stimulus and seal-test windows, and click **Analyze sweep**.
The demo defaults to **Off**. **IPFX default** uses the upstream 10 kHz detection cutoff. For recordings
sampled at 20 kHz or slower, select a cutoff below Nyquist or turn off the
primary detection filter. IPFX still applies its own filtering for other
waveform measurements.

The demo supports one-dimensional current-clamp series under NWB
`/acquisition` and stimulus series under `/stimulus/presentation`, paired by
unique `sweep_number`. It applies stored conversion and offset before
converting to mV or pA. Stimulus data explicitly labeled pA or nA is also accepted. Paired series must share a clock. Files without paired
current can still be analyzed for voltage spikes. The loader reads the local
file into memory. Modern intracellular-recordings table pairing and remote
NWB are outside this adapter's initial scope.

Square-step suggestions are based on constant-current runs. A unique longest
step bracketed by holding current is proposed as the stimulus. A unique
earlier hyperpolarizing step is proposed as the seal test. You can choose a
different step or clear either assignment. Review the proposed roles against
the recording protocol.

## Public TypeScript API

For a Vite-based consumer, add `browser/packages/ipfx-browser` as a local
workspace or file dependency and build the wheel with `npm run wheel` in this
workspace. Copy that wheel to the consumer's static assets. The package
exports TypeScript source for bundlers that handle module workers constructed
with `new Worker(new URL(..., import.meta.url))`. Configure Vite workers with
`worker: { format: 'es' }`.

```ts
import { createAnalysisSession, type SampleWindow, type Sweep } from 'ipfx-browser'

const wheelUrl = new URL(
  import.meta.env.BASE_URL + 'ipfx_analysis-2.1.2+browser.1-py3-none-any.whl',
  document.baseURI,
)
const session = createAnalysisSession(wheelUrl)

export function analyzeSelectedSweep(
  sweep: Sweep,
  stimulus?: SampleWindow,
  sealTest?: SampleWindow,
) {
  return session.analyze(sweep, {
    stimulus,
    sealTest,
    settings: { detection: { filter: { mode: 'custom', cutoffKhz: 5 } } },
  })
}

// Call from the owning view's cleanup hook.
export function disposeAnalysis() {
  session.dispose()
}
```

- **Input.** Use equally sized `Float64Array` values for `timeSeconds`,
  `voltageMv`, and optional `currentPa`. Time must be strictly increasing and
  samples finite. Sample windows use zero-based first and last sample indices
  into the original arrays. The bridge passes those sample times to the Allen
  functions, which apply their own endpoint conventions. The stimulus window
  controls evoked spike detection and train timing. Without it, spike detection
  covers the full trace and train/QC return an unavailable status.
- **Configuration.** `settingsSchema` validates portable settings and applies
  defaults. `AnalysisSettings` accepts a partial detector configuration, the
  clipped-spike train option, and optional overrides of the four sweep QC
  thresholds. Filter modes are `default`, `off`, and `custom` with
  `cutoffKhz`. Recorded filter cutoff identifies the primary detector setting.
- **Output.** `spikes` preserves Allen column names and sample indices. Allen
  train keys include `avg_rate` in Hz and interval/latency values in seconds.
  QC returns metrics in mV, a pass flag, and Allen failure reasons. QC uses
  Allen's noise and stability window helpers with the caller's selected
  stimulus and, when supplied, begins pre-stimulus measurement after the seal
  pulse. Passives return Allen's dimensionless sag fraction, a single-sweep
  input resistance estimate in MΩ, and tau in seconds. The passive calculation
  references the step to its preceding holding current. Each passive can be
  missing independently. Short pulses can yield resistance or tau while sag
  remains unavailable.
- **Errors and lifecycle.** Invalid inputs or Python execution failures reject
  the promise. Missing protocol context is represented by an `unavailable`
  result for the affected group. Nonfinite result cells become `null`. Calls
  run serially and do not detach caller-owned arrays. `dispose()` stops the
  worker and rejects pending requests. Reuse a session across sweeps.
- **Provenance.** Each result records IPFX and Pyodide versions, resolved
  detection settings, QC thresholds, and windows. The application should
  associate the result with its own recording and sweep identifiers.

The wheel is assembled from this checkout's Allen source, which matches the
IPFX 2.1.2 analysis modules apart from the sweep-QC import and resource changes.
Its analysis package version distinguishes the browser build. Allen's license
is bundled with the wheel. The same wheel can run on native Python for
comparisons. See [the license](../LICENSE).

## Verify and deploy

```zsh
cd /Users/cudmore/Sites/ipfx/browser
python3 -m venv .venv
source .venv/bin/activate
python3 -m pip install numpy pandas scipy h5py
npm run wheel
python3 tests/test_bridge.py
npx playwright install chromium
npm run test:browser
```

The browser test builds the site, serves it at `/ipfx/`, uploads a generated
square-step fixture, and compares browser spike indices, train metrics, QC,
and passives against the native wheel. It needs access to the Pyodide CDN.

Run `npm run build` and serve `apps/demo/dist/` on a static host. Relative asset
paths support deployment under a subdirectory. Use `npm run preview` to check
the production build locally. Set the browser wheel version in `analysis-wheel.json`.
