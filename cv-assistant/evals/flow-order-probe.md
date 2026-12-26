# Experimental PDF flow-order oracle

This is an offline evaluation, not a production gate or the frozen PDF comparison. A caller supplies independent expected anchors grouped by logical flow. The oracle compares each flow's unique, non-overlapping anchors in PDF extraction order and permits interleaving between flows. It returns `indeterminate` when a flow has too few anchors or any anchor is missing, duplicated, overlapping or split across pages. It preserves punctuation and symbols during matching; extraction differences can therefore cause an indeterminate result.

Run from `cv-assistant` with Chromium and installed dependencies:

```sh
node -r tsconfig-paths/register -r sucrase/register/ts evals/flow-order-probe.ts /tmp/cva-flow-order
node -r tsconfig-paths/register -r sucrase/register/ts evals/flow-order-renderer-probe.ts /tmp/cva-flow-renderer
```

The first command prints raw synthetic HTML controls. On the tested local Chromium environment, valid page-wise interleaving passes; a reversed flow is detected; duplicate, overlapping, split, word-boundary and `C`/`C++` collision controls are indeterminate. The script saves PDFs and raster pages for inspection. Some raw CSS controls are not supported CVA layouts.

The second command renders the synthetic LONG resume through a typed two-column layout and the legacy two-column Atrium design. Both outputs span three pages in the tested environment. Independent anchors from the original content pass; when two rendered experience bullets are deliberately swapped, the oracle detects the mismatch. The typed render reports a nonblocking empty-column warning on page two. The product renderer receives the altered content as its own expected content, so its passing checks do **not** prove that it missed an independently specified mismatch. Inspect the images before interpreting these results.

The caller currently supplies flow membership manually. Production `Expected` records do not identify stable items or flows. Internal columns, arbitrary legacy CSS, repeated text, layout-specific reading order, cross-page text fragments and text transformed by the renderer remain unresolved. This oracle checks only extracted sequence; it does not verify visual placement, PDF tags, screen-reader behavior, ATS behavior, missing content or duplicate content. Do not use its `pass` as a publication-quality or accessibility guarantee.
