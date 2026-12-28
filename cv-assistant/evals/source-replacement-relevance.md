# Synthetic source-replacement relevance diagnostic

When a letter proof check is unavailable, the product now keeps the overlap check and leaves the sentence out when that check does not choose a replacement. A sole cited profile sentence is no longer substituted just because it is the only citation. The owner chose to omit and explain an uncertain sentence when no reliable source match exists.

The [24 synthetic pairs](fixtures/source-replacement-relevance-v1.json) were drafted without inspecting the implementation and contain 10 clearly related, 10 unrelated and four ambiguous pairs. A separate reviewer agreed on the clear groups but considered A03 related and A04 arguably related; the ambiguous group remains separate. A related source does not prove every detail in a rewrite. The examples are selected diagnostics, not estimates of real-world frequency or semantic correctness.

On `ac26e1d`, the former sole-source behavior selected 10/10 related and 10/10 unrelated sources. The overlap-only path, which is now the product path, selected 4/10 related and 0/10 unrelated; it also selected one of four ambiguous cases. A separate reviewer repeated the earlier counts. Several related examples use paraphrases or different languages, so this simple overlap threshold is not a reliable relevance solution. The [captured output](fixtures/source-replacement-relevance-v1-baseline-ac26e1d.json) includes the individual selections from that earlier run.

A second independently drafted [16-case adversarial set](fixtures/source-replacement-adversarial-v1.json) contains distinct duties with overlapping language and related paraphrases with little overlap. A separate label reviewer judged the pairs consistent with those categories. The existing overlap-only path selected 3/8 distinct-duty sources and 0/8 related sources; the sole-source path selected all 16. Another reviewer repeated those counts. See the [individual output](fixtures/source-replacement-adversarial-v1-baseline-ac26e1d.json). These selected cases show that shared words alone can both accept a different duty and miss a related paraphrase; they do not establish production rates.

Run from `cv-assistant`, with no model, provider or database:

```sh
node -r tsconfig-paths/register -r sucrase/register/ts evals/source-replacement-relevance.ts
node -r tsconfig-paths/register -r sucrase/register/ts evals/source-replacement-relevance.ts --adversarial
```
