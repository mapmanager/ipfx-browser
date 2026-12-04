# IPFX in the browser

IPFX Browser is a headless TypeScript library for Allen Institute IPFX
current-clamp analysis. A Vue/Vite static demo shows how to use the library
with local NWB recordings. Each analysis session runs Python in one dedicated
Pyodide worker and initializes it on the first request. The demo reads local
NWB files in the browser. Recording data stays in the page and worker, while
Pyodide and its scientific dependencies are downloaded from the versioned
Pyodide CDN. The analysis wheel is served with the site.

## Run the demo

Use Node.js 22.13 or newer and Python 3.11 or newer. Build the local Signal Viewer dependency as described below before first setup.

```zsh
cd /path/to/ipfx-browser/browser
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
converting to mV or pA. Stimulus data explicitly labeled pA or nA is also accepted.
For ampere-labeled current commands, the loader recognizes a narrow
mislabeled-pA case with explicit identity conversion, zero offset,
and a finite raw peak of 1–10,000. Paired series must share a clock. Files without paired
current can still be analyzed for voltage spikes. The loader reads the local
file into memory. Modern intracellular-recordings table pairing and remote
NWB are outside this adapter's initial scope.

The demo uses the public `proposeRecordingEpochs()` helper on command traces
with a common sample clock to propose square-step windows. Amplitude variation helps distinguish stimulus from a
prepulse. When all candidate amplitudes are fixed, a uniquely longest step can
be suggested. Conflicting candidates remain unassigned. The same reviewed
windows apply to all aligned sweeps, including zero-current sweeps. The
displayed current level is measured relative to the sweep's initial holding
current. Use **Analyze all sweeps** to run the recording and select a sweep to
inspect its result. A uniquely identified fixed hyperpolarizing seal pulse
before or after the stimulus is preselected.

The demo plots regularly sampled voltage and current with MapManager Signal
Viewer. It uses the existing voltage plot for irregular timestamps. The viewer
is currently a local package dependency. Use the checkout layout below and
build the viewer before installing or building the demo. The demo lockfile
resolves the viewer at `../../cs_project/mapmanager-web-components` relative
to the `browser/` directory. In this example, `ipfx-browser/` and
`cs_project/` share a parent directory:

```zsh
cd /path/to/cs_project/mapmanager-web-components
npm ci
npm run build:lib -w @mapmanager/signal-viewer
cd /path/to/ipfx-browser/browser
npm ci
```

## Use IPFX Browser from another application

- [Install the TypeScript package and matching wheel](docs/installation.md)
- [Detect spikes over a whole response in your application](docs/quickstart.md)
- [Public API, settings, and batch results](docs/api.md)

## Verify and deploy

```zsh
cd /path/to/ipfx-browser/browser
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
the production build locally. Set the browser wheel version in `packages/ipfx-browser/analysis-wheel.json`. The client checks the loaded wheel version before analysis.

To include the real-recording batch parity check, activate the test Python
environment and run:

```zsh
IPFX_REAL_NWB="/path/to/dandiset-001261/sub-CG562/sub-CG562_ses-Recordings-from-animal-CG562-on-01-Aug-2023_obj-1gadmzr_icephys.nwb" npm run test:browser
```

### Deploy on GitHub Pages

In the repository settings, choose **Pages → Build and deployment → Source →
GitHub Actions**. The [demo workflow](../.github/workflows/browser-pages.yml)
runs on pushes to `ipfx-browser` and can also be started from the Actions tab.
It checks out a pinned Signal Viewer revision, runs the browser package
checks, and deploys the Vite output and Python wheel together. To upgrade
Signal Viewer, update the workflow's checkout revision and verify the build.
