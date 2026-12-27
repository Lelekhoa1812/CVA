# Experimental PDF flow-order oracle

This is an offline evaluation, not a production gate or the frozen PDF comparison. A caller supplies expected anchors grouped by logical flow. The oracle compares matched anchors in PDF extraction order and permits interleaving between flows. It intends to abstain on ambiguous anchors, but the current implementation can still report a reversal using other anchors when one is missing, or fail to mark an overlap with a duplicated anchor in another flow. It preserves punctuation and symbols during matching; extraction differences can also lead to an indeterminate result.

**Known false reversal:** the current substring matcher can treat an expected anchor as present when it appears only at the start of a longer, different text leaf. For example, an expected `Amber first anchor` can match `Amber first anchor extended`, making an out-of-order result unreliable. Do not use this oracle as a product warning or publication gate. A candidate warning was held after this was independently reproduced.

Run from `cv-assistant` with Chromium and installed dependencies:

```sh
node -r tsconfig-paths/register -r sucrase/register/ts evals/flow-order-probe.ts /tmp/cva-flow-order
node -r tsconfig-paths/register -r sucrase/register/ts evals/flow-order-renderer-probe.ts /tmp/cva-flow-renderer
```

The first command prints raw synthetic HTML controls. On the tested local Chromium environment, valid page-wise interleaving passes; a reversed flow is detected; duplicate, overlapping, split, word-boundary and `C`/`C++` collision controls are indeterminate. The script saves PDFs and raster pages for inspection. Some raw CSS controls are not supported CVA layouts.

The second command renders the synthetic LONG resume through a typed two-column layout and the legacy two-column Atrium design. Both outputs span three pages in the tested environment. Independent anchors from the original content pass; when two rendered experience bullets are deliberately swapped, the oracle detects the mismatch. The typed render reports a nonblocking empty-column warning on page two. The product renderer receives the altered content as its own expected content, so its passing checks do **not** prove that it missed an independently specified mismatch. Inspect the images before interpreting these results.

The caller currently supplies flow membership manually. Production `Expected` records do not identify stable items or flows. Internal columns, arbitrary legacy CSS, repeated text, layout-specific reading order, cross-page text fragments and text transformed by the renderer remain unresolved. This oracle checks only extracted sequence; it does not verify visual placement, PDF tags, screen-reader behavior, ATS behavior, missing content or duplicate content. Do not use its `pass` as a publication-quality or accessibility guarantee.

PDF.js tagged-structure exploration found that one plain, long list item can appear as page-local fragments on three pages; a forced-break control also produced a first fragment exactly equal to a shorter expected anchor. Exact matching against a page-local tag alone is therefore insufficient. In that forced-break PDF, raw PDF structure references appear to connect the fragments to a shared logical list item; a complete mapper and its behavior across layouts and PDF generators still need verification.

A corrected local exploratory mapper used each page's `StructParents` value to resolve marked content through the raw parent tree and find its nearest logical list-item ancestor. It associated the fragments of a forced split over two pages and a natural split over three pages; an independent reviewer repeated both controls. The app's typed and legacy synthetic PDFs also contain link-annotation entries in that tree, which are not page arrays. These are limited observations, not a safe matcher: the experiment assumes a flat parent tree, parses PDF.js marked-content IDs, and does not establish correct nested-content handling, complete text coverage, resource bounds or behavior on malformed tags. Its scratch fixtures and mapper are local experiments, not a portable regression suite. Keep the proposed user-facing warning isolated until a bounded, reproducible implementation passes adversarial and real-renderer controls.
