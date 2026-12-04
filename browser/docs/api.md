# Public TypeScript API

Import from `ipfx-browser`. The [installation guide](installation.md) covers
the matching wheel, and the [quickstart](quickstart.md) shows whole-response
detection from a caller's existing sweep arrays.

## Session and analysis

- **Startup.** A session is lazy. Call `session.prepare()` to warm up
  the worker at a useful point in your workflow. Analysis automatically joins
  the same initialization, and a later call can retry after failure.
  `session.subscribeReadiness(listener)` sends the current stage immediately
  and returns an unsubscribe function. The NWB demo starts preparation when a
  recording opens and displays readiness separately from completed sweep counts.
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
  stimulus and, when supplied, begins pre-stimulus measurement after a seal
  pulse that precedes the stimulus. Passives return Allen's dimensionless sag fraction, a single-sweep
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

## Batch analysis

For an entire recording, call `session.analyzeBatch(requests, options)`.
Each request contains a unique `id`, a lazy `load()` callback returning a sweep,
and optional per-sweep `options`. Batch `defaults` can carry common windows and
settings. A per-sweep setting replaces the corresponding top-level default.
The batch loads and analyzes one sweep at a time and returns a `Map` of success
or error results keyed by ID. Pass `onProgress` for completed and total counts.
To clear an inherited window for one sweep, pass that option as `undefined`.
Sweep-specific failures are recorded by ID. Worker startup failure or disposed
sessions can reject the batch.

## Detection settings

Use `settingsSchema.parse()` for runtime validation and defaults. These keys
are under `settings.detection`:

| Field | Units | Library default |
| --- | --- | --- |
| `dvCutoff` | V/s (equivalently mV/ms) | 20 |
| `maxIntervalSeconds` | s | 0.005 |
| `minHeightMv` | mV | 2 |
| `minPeakMv` | mV | −30 |
| `thresholdFraction` | fraction, greater than 0 and at most 1 | 0.05 |
| `filter` | mode, with kHz for custom cutoff | `{ mode: 'default' }` |

On regularly sampled traces, the default Allen cutoff is 10 kHz. It must
be below Nyquist. At a sampling rate of 20 kHz or less, choose **Off** or
a lower valid cutoff. **Off** disables the primary detection filter.
Some waveform measurements use their own filtering. Custom filtering
requires evenly spaced samples.

At the top level, `excludeClippedFromTrain` defaults to false. The optional
`qc` object can override `pre_noise_rms_mv_max`, `post_noise_rms_mv_max`,
`slow_noise_rms_mv_max`, and `vm_delta_mv_max`.

## Protocol ownership

Callers can supply known windows or request suggestions with
`proposeRecordingEpochs(currents)`. This synchronous TypeScript helper takes
one or more aligned command arrays in pA and returns inclusive sample windows
labeled `baseline`, `stim`, `seal_test`, or `unknown`. It works without a
worker. The caller must ensure the arrays share a sample clock. The helper
checks sample counts and rejects nonfinite values. For square steps it uses
timing and amplitude evidence across sweeps, including flat sweeps that share
timing inferred from other sweeps. A set of flat commands alone can establish
baseline but cannot locate a zero-current stimulus interval. Ambiguous
windows stay `unknown` and can overlap when sweep boundaries conflict.

```ts
import { proposeRecordingEpochs } from 'ipfx-browser'

const epochs = proposeRecordingEpochs(alignedCurrentSweeps)
const stimulus = epochs.find(epoch => epoch.role === 'stim')
const sealTest = epochs.find(epoch => epoch.role === 'seal_test')
// Review the suggestions before using them.
const result = await session.analyze(sweep, { stimulus, sealTest })
```

Analysis uses the windows explicitly supplied by the caller.
`stimulus` enables the train and
QC outputs and limits the spike analysis window. An explicit `sealTest`
and aligned current enable the passive measurements, including when the
stimulus window is omitted.

## Recording-level f–I analysis

Call `analyzeFi(points, { fitRangePa })` after analyzing the long-square
sweeps with explicit stimulus windows. It runs synchronously in TypeScript
and does not need a worker. Each point has a unique `sweepId`, a signed
`currentPa` relative to holding current, and a finite nonnegative `rateHz`
from `result.train.value.avg_rate`. Omit failed sweeps or unavailable rates.
Keep valid zero-rate sweeps as 0 Hz. The caller chooses any QC exclusions.

The result contains the measured points sorted by current, the observed
`rheobasePa` and `rheobaseSweepId`, and a `fit` measurement. Rheobase is the
lowest strictly positive current with a positive rate. Ties use input order.
Both rheobase fields are null if there is no such sweep.

The fit uses ordinary least squares with an intercept over positive-rate
sweeps, including firing at zero or negative current, as in Allen's
long-square analysis. Each sweep is one observation. The optional inclusive
`fitRangePa: { min, max }` applies only to the fit. A successful fit returns
`slopeHzPerPa`, `interceptHz`, and the fitted `sweepIds`. With fewer than two
distinct fitted currents, the fit is unavailable. Negative slopes are kept.

In the demo, **Analyze all sweeps** computes this summary when usable
stimulus windows and command data are present. The scatter plot shows all
measured points and draws the line only over its fitted current range.

## Machine-readable field descriptions

Import `analysisResultMetadata` from `ipfx-browser` once per client. The
catalog provides a version and plain, JSON-serializable field descriptions
with `label`, `unit`, and `description`. A unit of `null` means that no
physical unit applies. A unit of `"1"` denotes a dimensionless quantity.

```ts
import { analysisResultMetadata } from 'ipfx-browser'

const { label, unit, description } = analysisResultMetadata.fi.fit.slopeHzPerPa
```

Keys match the measurement names in spike rows, successful train and QC
values, passive `value.values`, and f–I results. The catalog describes
scientific fields. Callers still read the result's status to distinguish
unavailable measurements, missing values, and valid zeros. Callers can
use the metadata for tables, tooltips, documentation, or exports.

## Summarize a completed batch

Pass the map returned by `session.analyzeBatch()` to `summarizeBatch(batch)`.
The helper returns success and failure counts, the total number of detected
spikes, one row per sweep, and one row per spike. Successful sweep rows
preserve the train, QC, and passive results with their availability states.
Failed rows retain their sweep ID and error.

Spike rows carry the batch sweep ID, the zero-based index within that sweep's
spike results, the epoch role, and the original spike features. Roles use
the spike threshold sample and inclusive window boundaries. By default the
helper reads the stimulus and seal-test windows recorded in provenance.
Pass `{ epochsBySweep }` to use explicit epoch annotations for individual
sweeps, including baseline intervals. Missing or overlapping matches are
reported as `unknown`. Summary generation does not rerun IPFX.
