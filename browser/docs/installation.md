# Install IPFX Browser in a Vite app

IPFX Browser has two pieces from the same checkout: the TypeScript package
`ipfx-browser` and its matching Python wheel. Install the package in the
frontend and serve the wheel as a static asset. The browser worker downloads
the pinned Pyodide runtime and scientific dependencies from the Pyodide CDN.
Native Python is needed to build the wheel, and analysis itself runs in the
browser.

## Build the package and wheel

Run from the IPFX checkout after installing the browser workspace dependencies. The package build does not build the Vue demo or Signal Viewer.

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

The tarball contains compiled JavaScript, TypeScript declarations, and a
bundled module worker. It has no Vue or Signal Viewer dependency. The
[quickstart](quickstart.md) builds the wheel URL from Vite's `BASE_URL`
for deployment under a subpath.

To verify the release from an isolated Vite consumer, run this from
`browser/` and open the URL printed by the script:

```sh
sh tests/consumer/verify.sh
```

The consumer installs the tarball, type-checks and builds its production
assets, and runs `analyzeBatch()` and `summarizeBatch()` when opened.
It uses vanilla TypeScript and requires registry access to install dependencies
and browser access to the Pyodide CDN for analysis.

Deploy the wheel along with the rest of the static site. Use
`analysisWheelFilename` from the installed package when constructing its URL.
Startup checks the loaded wheel version against the client, so update both
artifacts together. If startup fails, check the wheel request for a valid wheel
response and confirm the browser can load Pyodide assets from the CDN.
