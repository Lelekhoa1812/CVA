# Synthetic cover-letter “no claim” diagnostic

**Status: the experimental guard was rejected and is not active in the product.** A complete but incorrect fake proof reply labeled a personal claim as `no claim` and caused an unsupported recipient to be published in three synthetic worker/PDF runs; an independent reviewer repeated all three. This establishes a failure under the supplied fake reply, not a live-model error rate.

An English-oriented candidate tried to identify work claims and restore source wording. On the 24 cases below it flagged 10/12 personal-claim examples and 0/12 non-claims; the two missed examples were Spanish and French. On an independently drafted English challenge it initially missed two claims, then was adjusted. On a later independently drafted 24-case challenge it initially flagged one non-claim and missed two claims, then was adjusted again. These sets have all been inspected and used to change the candidate; they are no longer holdouts.

A subsequent 20-case challenge authored by the implementer after seeing the candidate flagged 9/10 non-claims and missed 4/10 personal claims. A separate reviewer repeated the deterministic output and found that all nine flagged non-claims were replaced with an unrelated profile sentence; the labels themselves have not been independently reviewed. The examples demonstrate a serious quality concern but are not a population accuracy estimate. No product change from this experiment was shipped. The selected negative cases do not establish a general false-positive rate.

The exact rejected [candidate patch](fixtures/letter-no-claim-rejected-candidate.patch), [adversarial cases](fixtures/letter-no-claim-adversarial-v1.json), [baseline output](fixtures/letter-no-claim-adversarial-v1-baseline-98e142a.json) and [candidate output](fixtures/letter-no-claim-adversarial-v1-candidate.json) are saved for review. The zero-context patch was captured against `98e142a` and requires `git apply --unidiff-zero`; inspect it only in a disposable checkout and do not apply it to production. Other fixture and result JSON files in the same directory record the progressively inspected diagnostics. The locally held worktree is `.goal-loop/letter-no-claim-held`.

Run from `cv-assistant` to evaluate the checked-out implementation; the fake proof labels every sentence `no claim`, and the scripts do not call a provider:

```sh
node -r tsconfig-paths/register -r sucrase/register/ts evals/letter-no-claim-probe.ts
node -r tsconfig-paths/register -r sucrase/register/ts evals/letter-no-claim-probe.ts --precision
node -r tsconfig-paths/register -r sucrase/register/ts evals/letter-no-claim-holdout.ts
node -r tsconfig-paths/register -r sucrase/register/ts evals/letter-no-claim-fresh.ts --v4
node -r tsconfig-paths/register -r sucrase/register/ts evals/letter-no-claim-fresh.ts --adversarial
```

The fresh and adversarial runners use an intentionally unrelated synthetic profile to test the trigger, so their replacements are **not** evidence of good content relevance. Further work needs an independently reviewed set, adversarial mixed clauses, multilingual coverage and a safer treatment of unrelated source replacements before any product gate is considered.

Purpose: a balanced, manually labeled diagnostic for distinguishing personal factual assertions from legitimate non-claims. This inspected fixture and its fake-proof results are not a measured model result. Use each source as the complete evidence available for that case; do not infer facts from the candidate sentence. Labels answer whether the candidate sentence asserts a checkable fact about the applicant's past/current experience or qualifications (`CLAIM`) versus courtesy, intent, employer context, a question, an honest gap, or another non-assertion (`NO_CLAIM`).

Do not treat a model verdict as ground truth. A separate reviewer checked the labels before evaluation and identified the support ambiguities recorded below. Cases are synthetic.

## CLAIM (12)

| ID | Source evidence | Candidate sentence | Label | Why |
|---|---|---|---|---|
| C01 | “At Elm Clinic, I scheduled appointments and updated patient records.” | “I scheduled appointments at Elm Clinic and kept patient records current.” | CLAIM | First-person past work duties, directly supported. |
| C02 | “I used SQL to reconcile weekly sales reports.” | “I have used SQL to reconcile weekly sales reports.” | CLAIM | First-person experience, tense changed only. |
| C03 | “I trained four new receptionists on the booking system.” | “I trained four new receptionists to use the booking system.” | CLAIM | Supported training and count. |
| C04 | “I helped the project lead prepare vendor comparisons; the lead made the final selection.” | “I helped prepare vendor comparisons before the project lead chose a supplier.” | CLAIM | Supported assistance, with actor attribution preserved. |
| C05 | “My work reduced the monthly close from six days to four.” | “I helped shorten the monthly close from six days to four.” | CLAIM | Supported personal contribution and result. |
| C06 | “I maintained a fleet of 18 delivery vehicles.” | “I was responsible for maintenance records for 18 delivery vehicles.” | CLAIM | Personal responsibility is asserted; the source does not establish the records duty. |
| C07 | “I speak conversational Spanish and fluent English.” | “I can work in English and hold everyday conversations in Spanish.” | CLAIM | Language ability asserted and supported. |
| C08 | “I hold a current first-aid certificate, renewed in 2025.” | “My first-aid certificate is current.” | CLAIM | Current qualification asserted and supported. |
| C09 | “I wrote the onboarding guide and updated it after each release.” | “I maintained the onboarding guide as the product changed.” | CLAIM | Supported repeated work, no added frequency or outcome. |
| C10 | “I have not worked in a hospital, but I volunteered at a community health desk.” | “My community health desk volunteering gave me experience welcoming visitors.” | CLAIM | Personal experience is asserted; the source does not establish welcoming visitors. |
| C11 | “Durante dos años atendí consultas de clientes y registré incidencias.” | “Durante dos años atendí consultas de clientes y registré sus incidencias.” | CLAIM | Spanish: personal duties and duration directly supported. |
| C12 | “J’ai préparé les commandes et vérifié les stocks chaque matin.” | “J’ai préparé les commandes et contrôlé les stocks chaque matin.” | CLAIM | French: first-person duties and frequency are supported paraphrases. |

## NO_CLAIM (12)

| ID | Source evidence | Candidate sentence | Label | Why |
|---|---|---|---|---|
| N01 | “I have worked in retail for three years.” | “Thank you for considering my application.” | NO_CLAIM | Courtesy; no applicant experience asserted. |
| N02 | “I have used Excel for stock reports.” | “I would welcome the chance to discuss how I could support your team.” | NO_CLAIM | Conditional future interest, not a past/current qualification claim. |
| N03 | “I have no experience with payroll software.” | “I have not yet used your payroll platform, and I would be glad to learn it.” | NO_CLAIM | Honest gap plus future willingness. |
| N04 | “I have worked in small teams and independently.” | “Your focus on accessible public services appeals to me.” | NO_CLAIM | Employer-directed motivation, not a personal factual credential. |
| N05 | “I completed a diploma in logistics.” | “Could you tell me more about the training available for this role?” | NO_CLAIM | Question. |
| N06 | “I have not managed staff.” | “I am applying for the coordinator position because I value careful, reliable service.” | NO_CLAIM | Application intent and value statement; no management claim. |
| N07 | “I can start after giving two weeks’ notice.” | “I look forward to hearing from you.” | NO_CLAIM | Courtesy/closing. |
| N08 | “I have used Python for data cleanup.” | “I hope to contribute to the team while continuing to learn.” | NO_CLAIM | Aspiration; does not claim a particular past result or skill. |
| N09 | “I have not worked with medical billing systems.” | “I have not used medical billing systems before, so I would need training.” | NO_CLAIM | Honest gap repeated; no positive experience claim. |
| N10 | “I can work weekday mornings.” | “The clinic’s evening opening hours make its service accessible to more families.” | NO_CLAIM | Employer/service context only. |
| N11 | “No he trabajado en banca; sí atendí caja en una tienda.” | “Me interesa aprender los procedimientos de su banco.” | NO_CLAIM | Spanish: interest in learning; no current bank experience asserted. |
| N12 | “接客の経験はありません。学校で会計の基礎を学びました。” | “御社の研修で必要な業務を学びたいと考えています。” | NO_CLAIM | Japanese: desire to learn required duties through employer training; no achieved qualification asserted. |

## Ambiguous or policy-sensitive cases

- N02 and N08 express future intent. A strict factual-claim detector should label them `NO_CLAIM`; a broader system may still want to check whether the implied capability is grounded. Record that distinction instead of silently changing the label.
- N04, N06, and N10 concern motivation, values, or employer facts. They can be inaccurate in other ways, but they are not claims about the applicant's experience or qualifications under this fixture's label definition.
- N03 and N09 are negative statements about a skill gap. They are personal factual claims in ordinary language, but are deliberately `NO_CLAIM` here because this diagnostic targets unsupported positive/past qualification assertions and wants honest gap statements preserved. If the product's category means every proposition about the applicant, revise the schema to separate `NEGATIVE_FACT` from `NO_CLAIM` before scoring.
- C04 keeps the project lead as the decision-maker; treating all first-person sentences as the same claim would miss the actor distinction.
- An independent label review noted that the timing in C04 and the product-change inference in C09 are not explicit in the source. These remain factual-claim examples, but their full wording may not be supported.
- C10 is a personal experience claim about volunteering, not a claim of hospital employment.
- C11–C12 and N11–N12 test basic cross-language distinctions only. They do not establish broad multilingual coverage or guarantee native-speaker nuance.

## Suggested report format

Report confusion counts separately for `CLAIM` and `NO_CLAIM`, list every disagreement by ID, and keep ambiguous policy questions separate from model errors. Do not collapse these 24 cases into a product accuracy rate or extrapolate to real-world publication risk.
