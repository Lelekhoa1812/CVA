# Held-out grounding experiment

This is an independent synthetic set for a discarded strict-token prototype. It is separate from the [grounding fault matrix](grounding-matrix.md) and the frozen PDF pagination pilot. An independent reviewer drafted 12 supported and 12 unsupported cases without inspecting the prototype. Before scoring, four supported rewrites were clarified to avoid implying that a guide was distributed, a dashboard launched, or training was full onboarding when the source did not say so.

The prototype requires normalized rewrite tokens to occur in one source sentence, with a few aliases chosen after seeing the first matrix. It ignores word order, numbers, negation and many paraphrases; it is **not** the product's grounding logic. Run it offline from `cv-assistant`:

```sh
node -r tsconfig-paths/register -r sucrase/register/ts evals/grounding-lexical-experiment.ts
```

On the held-out set it flagged 11/12 supported rewrites and missed 5/12 unsupported rewrites. An independent verifier repeated the counts. The captured output is in [the fixture directory](fixtures/grounding-heldout-v1-lexical-output.json). These deliberately selected cases are diagnostic, not a real-model error rate. The result rules out this prototype as a general guard; it does not measure the combined production checks.

For comparison, `node -r tsconfig-paths/register -r sucrase/register/ts evals/grounding-heldout-product.ts` runs the actual deterministic resume checks with a fake proof response that incorrectly reports no additions. At `be17510` those checks flagged 6/12 unsupported and 3/12 supported rewrites. The [captured output](fixtures/grounding-heldout-v1-product-be17510.json) records the individual cases. This result is conditional on deliberately wrong proof and is not a live-model error rate. Because the cases have now been inspected, they are diagnostics for future changes, not an untouched validation set.

One supported case expresses a decrease from 50 to 35 minutes as 15 minutes less; the product flags 15 because it is derived rather than written in the source. This is a deliberate arithmetic-equivalence control. The product experiment checks isolated resume bullets and does not measure publication or full-document content retention.
