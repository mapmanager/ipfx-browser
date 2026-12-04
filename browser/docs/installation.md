# Install IPFX Browser in a Vite app

IPFX Browser has two pieces from the same checkout: the TypeScript package
`ipfx-browser` and its matching Python wheel. Install the package in the
frontend and serve the wheel as a static asset. The browser worker downloads
the pinned Pyodide runtime and scientific dependencies from the Pyodide CDN.
Native Python is needed to build the wheel, and analysis itself runs in the
browser.

## Build the package and wheel

Run from the IPFX checkout. These commands build the library artifacts
without setting up the Vue demo or Signal Viewer.

```sh
cd /path/to/ipfx/browser
python3 python/build_wheel.py
npm pack ./packages/ipfx-browser
```

The builder prints the wheel path under `apps/demo/public/`. npm prints the
tarball name. For the current checkout, those filenames are
`ipfx_analysis-2.1.2+browser.1-py3-none-any.whl` and
`ipfx-browser-0.1.0.tgz`.

## Install in the caller

```sh
cd /path/to/consumer
npm install /path/to/ipfx/browser/ipfx-browser-0.1.0.tgz
mkdir -p public
cp /path/to/ipfx/browser/apps/demo/public/ipfx_analysis-2.1.2+browser.1-py3-none-any.whl public/
```

For local development, you can instead install the package directory with
`npm install /path/to/ipfx/browser/packages/ipfx-browser`. Use the tarball
for an install independent of another checkout. Keep the tarball accessible
to anyone who installs from the consumer's lockfile. The package is currently
distributed locally. There is no registry install step.

Configure the consumer's Vite workers to emit ES modules. Merge this into
the existing configuration:

```ts
export default defineConfig({
  worker: { format: 'es' },
})
```

The package exports TypeScript source and constructs a module worker with
`new Worker(new URL(..., import.meta.url))`. The tested integration shape is
a Vite browser app. The [quickstart](quickstart.md) builds the wheel URL
from `BASE_URL` so it also works under a deployment subpath.

Deploy the wheel along with the rest of the static site. Use
`analysisWheelFilename` from the installed package when constructing its URL.
Startup checks the loaded wheel version against the client, so update both
artifacts together. If startup fails, check the wheel request for a valid wheel
response and confirm the browser can load Pyodide assets from the CDN.
