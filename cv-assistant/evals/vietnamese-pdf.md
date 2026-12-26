# Vietnamese PDF extraction smoke check

This offline synthetic check renders the existing LINH resume fixture in the Harbour design, runs the current render checks, and asserts six accented strings in extracted PDF text. It writes the PDF and page rasters for manual visual inspection. It does not check every field, a letter, other designs, screen readers, or scripts with different shaping needs.

Run from `cv-assistant` with installed dependencies and Chromium:

```sh
node -r tsconfig-paths/register -r sucrase/register/ts evals/vietnamese-pdf.ts /tmp/cva-vietnamese-pdf
```

On Node 24.11.0 and 24.11.1 with Darwin 25.6.0 arm64, local runs produced one 1240 × 1755 raster, passed the existing checks, and extracted all six strings. Two reviewers saw legible accents and no apparent clipping or overlap in the raster. This observation covers one fixture and environment; run it on the target renderer and inspect every page before generalizing.
