# Reading-order geometry exploration

This small offline probe prints five synthetic two-page HTML arrangements through Chromium and reports the first page's PDF extraction order and coordinates. For the internal-columns case it also compares PDF order with a naive top-to-bottom, then left-to-right sort. It uses raw test HTML and CSS: `grid-row` in the repositioned-grid control and `columns` in the internal-columns control are outside the legacy CSS sanitiser's property allowlist. The typed renderer separately supports internal columns. This is an oracle exploration, not a comparison of supported products or layouts and not part of the frozen pagination pilot.

From `cv-assistant`, after installing dependencies and Chromium:

```sh
node -r tsconfig-paths/register -r sucrase/register/ts evals/reading-order-geometry.ts
```

On Chrome for Testing 161.0.8219.4 on 25 December 2026, the internal-columns PDF extracted records 1 through 10 in column order. A top-then-left coordinate sort instead returned 6, 1, 7, 2, 8, 3, 9, 4, 10, 5. A coordinate-only oracle would therefore disagree with a valid column-major reading. The repositioned-grid control also demonstrates that DOM extraction and visual placement can differ. The [captured output](fixtures/reading-order-geometry-chromium-161.jsonl) records all five controls; other browser versions may differ. These examples motivate explicit flow semantics or an abstention for ambiguous sections; they do not prove how frequently a real CVA document is affected.
