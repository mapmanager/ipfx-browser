# Browser project

- Ask before choosing an ambiguous scientific convention or widening a dataset-specific correction. Inspect a representative recording and check its metadata and raw values first.
- Keep NWB loading and unit conversion in the demo. Keep epoch suggestions array-based. Keep the public IPFX API array-based and independent of Vue, plotting, and file formats.
- Use seconds, mV, and pA at the analysis boundary. Windows use inclusive sample indices. Document any exception and test its scope.
- Infer shared epoch timing across compatible sweeps. A zero-current sweep can share a stimulus window. Leave ambiguous roles available for review.
- Reuse one analysis worker for a batch. Load sweeps incrementally and retain errors and results by sweep ID.
- Use Signal Viewer's public API for regularly sampled traces. Verify that changing overlays preserves the viewport.
- Exercise new public IPFX Browser capabilities in the demo and use the public entry point a downstream caller would use.
- Run `npm run check`, `npm test`, and `npm run build` before handing off changes. Run browser parity when available, and report any verification limits.
- Keep generated wheels, build output, dependency directories, virtual environments, test reports, and local NWB recordings out of commits.
- When a local browser check or Git command is faster for Robert to run, give the exact macOS CLI recipe and state what it verifies.
