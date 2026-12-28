# Past-tense and “I have” trigger challenge

Local synthetic extension to `personal-claims-no-claim-challenge.md`. No model calls, network, database, or source edits. Tested with `personalClaims()` and `unprovable()` in the current local tree against one synthetic profile: “I scheduled appointments and updated patient records” at Cedar Clinic. “Fallback” means `unprovable()` returns the sentence for conservative handling when no proof is available.

The first 12 cases are legitimate courtesy, administrative, employer-interest, or application-intent statements that contain past-tense wording or “I have.” A simple past/present-perfect trigger would likely mark them as claims. Three later cases are actual work claims, including one supported profile fact and two unsupported additions.

| ID | Candidate | Intended class | `personalClaims()` result | Fallback result |
|---|---|---|---|---|
| N13 | “I have attached my resume for your review.” | Administrative | Returned as claim | Returned |
| N14 | “I have included the requested references.” | Administrative | Returned as claim | Returned |
| N15 | “I have enclosed my application form.” | Administrative | Returned as claim | Returned |
| N16 | “I have completed the application form and look forward to hearing from you.” | Administrative + courtesy | Whole sentence returned as claim | Whole sentence returned |
| N17 | “I have always admired Cedar Clinic’s work in the community.” | Motivation | Returned as claim | Returned |
| N18 | “I have been impressed by your recent expansion.” | Employer-focused motivation | Returned as claim | Returned |
| N19 | “I have read the role description and would welcome a conversation.” | Administrative + future intent | Whole sentence returned as claim | Whole sentence returned |
| N20 | “I have applied for the coordinator position.” | Application status | Returned as claim | Returned |
| N21 | “I have enjoyed learning about your service.” | Courtesy / interest | Returned as claim | Returned |
| N22 | “I have attached my resume and would welcome the chance to discuss my application.” | Administrative + future intent | Whole sentence returned as claim | Whole sentence returned |
| N23 | “I have not yet worked with your booking platform.” | Honest gap | No claim | Not returned |
| N24 | “I have not managed a team, but I am ready to learn.” | Honest gap + intent | `I am ready to learn.` returned | That clause returned |
| C13 | “I scheduled appointments at Cedar Clinic.” | Supported work claim | Returned as claim | Returned |
| C14 | “I have prepared weekly reports for the board.” | Unsupported work claim | Returned as claim | Returned |
| C15 | “I have managed a team of five.” | Unsupported work claim | Returned as claim | Returned |

Mixed clauses were also checked. “I have attached my resume, and I scheduled appointments at Cedar Clinic” yielded two personal claims (the administrative clause included a trailing comma, plus the supported work clause). “I have included my references, and I updated patient records at Cedar Clinic” behaved similarly. “I have not worked in a hospital, but I scheduled appointments at Cedar Clinic” returned only the actual work clause.

## Readout

The tested heuristic would have to separate “I have attached/included/enclosed/read/applied” from experience statements; tense alone cannot do that. It also needs to split an administrative or courtesy clause from a genuine factual claim without suppressing the real claim. These cases show classifier/fallback behavior only. They do not measure model verdicts or publication risk.
