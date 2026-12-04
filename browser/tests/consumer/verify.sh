#!/bin/sh
# Install and serve the package in a temporary project outside the workspace.
set -eu
browser_dir=$(CDPATH='' cd -- "$(dirname -- "$0")/../.." && pwd)
consumer_dir=$(mktemp -d)
trap 'rm -rf "$consumer_dir"' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

cd "$browser_dir"
wheel=$(python3 python/build_wheel.py)
npm run build --workspace ipfx-browser
npm pack ./packages/ipfx-browser --ignore-scripts --pack-destination "$consumer_dir"
cd "$consumer_dir"
printf '{"private":true,"type":"module"}\n' > package.json
npm install ./ipfx-browser-*.tgz
cp "$browser_dir/tests/consumer/index.html" "$browser_dir/tests/consumer/main.ts" .
mkdir public
cp "$wheel" public/

"$browser_dir/node_modules/.bin/tsc" --noEmit --strict --skipLibCheck \
  --target ES2022 --module ESNext --moduleResolution Bundler \
  "$browser_dir/node_modules/vite/client.d.ts" main.ts
"$browser_dir/node_modules/.bin/vite" build --base /consumer/
printf '\nOpen http://127.0.0.1:4179/consumer/ and look for “Packed IPFX Browser passed”.\n'
"$browser_dir/node_modules/.bin/vite" preview --host 127.0.0.1 --port 4179 --strictPort --base /consumer/
