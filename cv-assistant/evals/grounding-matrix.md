# Synthetic grounding fault matrix

This is a separate, versioned offline diagnostic; it does not change the frozen PDF pagination comparison. The fixture labels describe whether each synthetic rewrite follows its cited synthetic source. The runner exercises the real deterministic content checks, the resume proof adapter with a deliberately incorrect fake response that reports no additions, and the repair path. It makes no live model calls.

From `cv-assistant` after installing dependencies:

```sh
node -r tsconfig-paths/register -r sucrase/register/ts evals/grounding-matrix.ts
```

The runner reports counts, precision, recall, the fraction of supported rewrites left unchanged, and each resulting text. A flagged valid paraphrase can still retain its underlying fact by returning to the profile's wording, so rewrite retention is not the same as factual-content retention. Inspect outputs for actor, polarity, object, result and source attribution. A false acceptance here is conditional on the fake proof response being wrong; this fixture set does not estimate real-model error rates or represent all languages and occupations. The runner reports the measured gaps rather than making them passing expectations.

On source `2e584bd`, the [captured baseline](fixtures/grounding-matrix-v1-baseline-2e584bd.json) flagged 7 of 10 unsupported cases and kept 8 of 10 supported rewrites (precision 7/9, recall 7/10). It missed an unsupported object, result and manner; it restored valid fortnightly and first-person negation paraphrases. An independent reviewer repeated the counts. This small deliberately selected set is diagnostic, not a population estimate.
