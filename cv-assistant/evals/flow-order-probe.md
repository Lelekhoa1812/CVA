# Experimental PDF flow-order oracle

This is an offline evaluation, not a production gate or the frozen PDF comparison. A caller supplies expected anchors grouped by logical flow. The oracle compares matched anchors in PDF extraction order and permits interleaving between flows. It abstains when its matcher recognizes an expected anchor as missing, duplicated or overlapping another matched anchor. It preserves punctuation and symbols during matching; extraction differences can also lead to an indeterminate result.

**Known false reversal:** the current substring matcher can treat an expected anchor as present when it appears only at the start of a longer, different text leaf. For example, an expected `Amber first anchor` can match `Amber first anchor extended`, making an out-of-order result unreliable. Do not use this oracle as a product warning or publication gate. A candidate warning was held after this was independently reproduced.

Run from `cv-assistant` with Chromium and installed dependencies:

```sh
node -r tsconfig-paths/register -r sucrase/register/ts evals/flow-order-probe.ts /tmp/cva-flow-order
node -r tsconfig-paths/register -r sucrase/register/ts evals/flow-order-renderer-probe.ts /tmp/cva-flow-renderer
```

The first command prints raw synthetic HTML controls. On the tested local Chromium environment, valid page-wise interleaving passes; a reversed flow is detected; missing, duplicate, overlapping, split, word-boundary and `C`/`C++` collision controls are indeterminate. Missing and duplicate controls include a reversed remainder, which must not override ambiguity. The script saves PDFs and raster pages for inspection. Some raw CSS controls are not supported CVA layouts.

The second command renders the synthetic LONG resume through a typed two-column layout and the legacy two-column Atrium design. Both outputs span three pages in the tested environment. Independent anchors from the original content pass; when two rendered experience bullets are deliberately swapped, the oracle detects the mismatch. The typed render reports a nonblocking empty-column warning on page two. The product renderer receives the altered content as its own expected content, so its passing checks do **not** prove that it missed an independently specified mismatch. Inspect the images before interpreting these results.

The caller currently supplies flow membership manually. Production `Expected` records do not identify stable items or flows. Internal columns, arbitrary legacy CSS, repeated text, layout-specific reading order, cross-page text fragments and text transformed by the renderer remain unresolved. This oracle checks only extracted sequence; it does not verify visual placement, PDF tags, screen-reader behavior, ATS behavior, missing content or duplicate content. Do not use its `pass` as a publication-quality or accessibility guarantee.

PDF.js tagged-structure exploration found that one plain, long list item can appear as page-local fragments on three pages; a forced-break control also produced a first fragment exactly equal to a shorter expected anchor. Exact matching against a page-local tag alone is therefore insufficient. In that forced-break PDF, raw PDF structure references appear to connect the fragments to a shared logical list item; a complete mapper and its behavior across layouts and PDF generators still need verification.

A corrected exploratory mapper used each page's `StructParents` value to resolve marked content through the raw parent tree and find its nearest logical list-item ancestor. The following portable synthetic probe asserts a forced split over two pages, a natural split over three, a short item distinct from a longer item sharing its prefix, and distinct items with identical text. An independent reviewer repeated the probe on local Chromium. It also includes a link annotation; the app's typed and legacy synthetic PDFs contain annotation entries in the parent tree as well.

```sh
node -r tsconfig-paths/register -r sucrase/register/ts evals/tagged-flow-probe.cjs /tmp/cva-tagged-flow
node -r tsconfig-paths/register -r sucrase/register/ts evals/tagged-flow-probe.cjs /tmp/cva-tagged-flow-render --renderer
```

The probe also creates a nested parent tree and checks equivalent fragments; rejects synthetic duplicate keys, a parent-tree cycle, an overdeep parent tree and an oversized direct structure array; and rejects a nested marked-content scope. The nested-scope control was added after an independently reproduced synthetic PDF kept visible text while the earlier mapper silently dropped it. The mutation depends on the tested Chromium's emitted content operators; a different version may fail the fixture setup rather than prove the behavior. The mapper rejects nested marked content rather than interpreting it.

The optional renderer run additionally prints valid and deliberately reordered copies of the synthetic LONG resume in typed and legacy two-column layouts. On the tested local Chromium, each of the four three-page PDFs has one exact list-item match for each of 42 distinct expected experience bullets, and the first two match the intended valid or deliberately swapped order. This does not verify other content, all reading order, visual quality, screen-reader or ATS behavior, or user documents.

These are limited observations, not a safe matcher: the experiment parses PDF.js marked-content IDs, does not validate parent-tree `Limits`, and does not establish complete text coverage, end-to-end resource bounds or behavior on arbitrary malformed tags. Its traversal bounds do not make PDF parsing safe for untrusted input. Keep the proposed user-facing warning isolated until a bounded implementation passes adversarial and real-renderer controls.
