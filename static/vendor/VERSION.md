# Vendored front-end library

`htm-preact.js` is `preact/standalone.module.js` from the npm package `htm@3.1.1`, unmodified.
It bundles Preact 10 (with hooks) and htm, so the dashboard needs no build step and no network.

To update: `npm pack htm@<version> --ignore-scripts`, unpack it, and copy the same file here.

Licences: `LICENSE-htm.txt` (Apache-2.0), `LICENSE-preact.txt` (MIT).
