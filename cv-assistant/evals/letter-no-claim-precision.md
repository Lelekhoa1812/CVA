# Local synthetic challenge: personal-claim trigger

Run date: local workspace only. No model calls, network, database, or source edits. This probe calls the current `personalClaims()` and `unprovable()` exports against one synthetic profile: “I scheduled appointments and updated patient records” at Cedar Clinic. Each candidate is a rewritten sentence tied to that profile. The fallback column is what `unprovable()` returns when no proof is available; returned sentences would be sent through conservative source fallback/removal.

| Candidate | `personalClaims()` | `unprovable()` returns it? | Why this matters |
|---|---|---:|---|
| “I understand your clinic serves rural communities.” | `I understand your clinic serves rural communities.` | Yes | Employer-context knowledge is classified as a personal factual claim and then conservatively rejected. |
| “I know your company invests in apprenticeships.” | `I know your company invests in apprenticeships.` | Yes | Another employer statement; no applicant work fact is being asserted. |
| “I intend to support your customers.” | `I intend to support your customers.` | Yes | Applicant intent/future plan is recognized as experience. |
| “I aim to learn the scheduling system.” | `I aim to learn the scheduling system.` | Yes | Applicant learning intention is treated as a factual experience claim. |
| “I am grateful for the opportunity to apply.” | `I am grateful for the opportunity to apply.` | Yes | Courtesy is not in the explicit exclusion list and does not match the current courtesy bypass. |
| “I am passionate about your mission.” | `I am passionate about your mission.` | Yes | Motivation statement is not an experience claim, but it reaches conservative fallback. |
| “I have not managed people, but I am ready to learn.” | `I am ready to learn.` | Yes | The gap is correctly separated, but readiness to learn is still treated as a factual experience claim. |

Additional local classifier-only checks returned no claims for the ordinary phrases “Thank you for considering my application,” “I would welcome the chance to discuss how I could support your team,” “I plan to learn your payroll platform,” “I am eager to learn your payroll platform,” “Your clinic serves families across the region,” “Your role requires careful record keeping,” “I have no experience in medical billing,” and “I have not yet had the opportunity to work with payroll software.”

## Interpretation

This is a concrete precision concern for the no-proof fallback gate: the seven listed non-claims all become fallback problems in the local synthetic call. The result is conservative false rejection/removal pressure, not a published unsupported claim. Employer-context sentences starting with “Your …” are specially bypassed elsewhere, but first-person wrappers such as “I understand your …” and “I know your …” are not.

This probe does not test model verdict quality or publication rates. It does not establish multilingual behavior; the English-only personal marker means non-English cases need a separate review. A balanced follow-up should check both this false-positive set and unsupported personal factual claims that must remain gated.
