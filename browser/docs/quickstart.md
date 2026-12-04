# First integration: detect spikes in a selected sweep

Start here for a SanPy frontend that already loads time and voltage samples.
[Install the package and wheel](installation.md) before adding the caller code.

The host owns file loading, unit conversion, sweep selection, and plot
overlays. For whole-response detection, pass time in seconds and voltage
in mV as aligned, finite `Float64Array` samples. Supply current in pA only if
it is available on the same sample clock.

```ts
import {
  analysisWheelFilename,
  createAnalysisSession,
  settingsSchema,
  type Sweep,
} from 'ipfx-browser'

const wheelUrl = new URL(
  import.meta.env.BASE_URL + analysisWheelFilename,
  document.baseURI,
)
const session = createAnalysisSession(wheelUrl)

// Initialize the caller's parameter form from the public defaults.
// This caller chooses to leave the primary detection filter off initially.
const initialSettings = settingsSchema.parse({
  detection: { filter: { mode: 'off' } },
})

async function detectWholeResponse(sweep: Sweep, formValues: unknown) {
  const settings = settingsSchema.parse(formValues)
  return session.analyze(sweep, { settings })
}

// Example: supply the currently loaded sweep, then use result.spikes
// to draw markers or populate the spike table.
// const result = await detectWholeResponse(selectedSweep, initialSettings)
```

Create one session per owning view and reuse it across sweep selections.
Catch and display validation or analysis errors in the caller. Dispose the
session when the owning view is destroyed.

## Suggested first SanPy toolbar

Show editable **dV/dt cutoff (V/s)**, **minimum height (mV)**, **minimum peak
(mV)**, and **threshold-to-peak limit (s)**. Offer detection filter modes
**Off**, **IPFX default**, and **Custom**, with a cutoff in kHz for Custom.
Put **threshold fraction** under advanced settings if it is useful.
Keep the editable form state separate from the last completed result.
Use `settingsSchema.parse()` on submit and display validation errors alongside
the relevant inputs. See [settings and units](api.md#detection-settings).

When the user selects **Detect spikes**, analyze the selected response and
store the result with its recording and sweep identifier. If the user changes
sweeps while analysis is running, show the result only for the sweep it
belongs to. Plot each finite `peak_t` and `peak_v` as a marker, and use
`peak_index` to link back to the original sample.

## Startup and protocol windows

The first analysis starts Pyodide automatically. For a faster first click,
the host can call `prepare()` when the analysis toolbar is opened.
Subscribe to readiness to show initialization stages and offer a retry.
Keep the same session for subsequent sweeps, and unsubscribe during cleanup.

The public API offers `proposeRecordingEpochs()` as an optional, separate
square-step inference helper. Analysis only uses windows you pass explicitly. Omitting `stimulus` and
`sealTest` analyzes spikes over the whole response, with train, QC, and
passives reported as unavailable. When the host has trusted protocol windows,
it can pass them explicitly without changing the sweep data model.
See the [API reference](api.md) for the window, batch, and result contracts.
