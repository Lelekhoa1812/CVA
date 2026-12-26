# Synthetic attribution challenge

This 16-case set was independently drafted before the inverse-actor candidate was scored. It contains eight supported and eight unsupported rewrites about actors, objects, helper roles and negation. The runner calls the deterministic `checkBlock` directly; it simulates the situation in which a model proof check does not catch an added claim. It is not a live-model or PDF publication error rate.

Run from `cv-assistant`:

```sh
node -r tsconfig-paths/register -r sucrase/register/ts evals/attribution-challenge.ts
```

At baseline `b465bfc` and the inverse-actor candidate, the check flagged 3/8 unsupported rewrites and retained 7/8 supported rewrites. An independent reviewer reproduced both results. It missed passive attribution, an unsupported claim following another actor's negated action, a selection transfer, a refund transfer and a colleague's action. It restored a supported combined negative-and-positive sentence; a conservative interpretation of negation scope can justify that restoration. Some judgments are nuanced: the preserved support-role paraphrase does not explicitly repeat who negotiated, but does not assert that the applicant did so.

The set is now inspected and is no longer a fresh holdout. It does not contain the separately reproduced individual-to-team case that the candidate targets. Expand coverage with independently drafted fixtures and actual worker/PDF tests before making broader claims about attribution.
