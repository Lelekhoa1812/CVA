# Handoff: CV Assistant gap-filling rounds

_Written: 24 December 2026. Focus for next session: general continuation._

**Start here:** the active audit and refinement mission, current approvals and resume point are in [GOAL.md](GOAL.md). The last production deployment recorded in this handoff is `5eec520`, with CI passed.

## 1. Goal & Scope
- Keep finding and filling gaps in CV Assistant, above all the resume and cover letter maker (custom layouts, visual checks, no invented claims).
- Standing brief from the user: confirm product choices before building new features, use the audit, research, frontend and QA skills in [GOAL.md](GOAL.md), use `gpt-6-luna` for subagents and push verified changes to `origin/main`.
- App in `cv-assistant/`. Overview: `README.md`; deploy steps: `cv-assistant/docs/deployment.md`.

## 2. Current State & Changes Made
- The owner approved omitting and explaining uncertain sole-source letter substitutions. The first [synthetic prototype](cv-assistant/evals/source-replacement-held-prototype.md) is held after independent review; it misses all 25 reviewed related cases and is not in the app. Continue the correspondence design and verify any later candidate against fresh fixtures.
- Live at https://cva-pi.vercel.app. Pushing does not deploy: staged build, wait for CI, promote, check signed out.
- Production baseline: `5eec520`. See [GOAL.md](GOAL.md) for changes on `origin/main`, including HTTP and provider bounds, search failure reporting, profile import Undo, resume recovery, paginated job and offer history, revisionless profile-save warnings, job stage rollback, and profile summary race guards. It also records the local PDF comparison and fit-preview branches.
- Current profile-summary work fixes duplicate entries receiving only one summary and ID-free experience saves reusing one stored identity. See GOAL for synthetic coverage and the still-pending choice about stale summaries after an edit. The previous search-session fix passed hosted CI: https://github.com/Lelekhoa1812/CVA/actions/runs/51677614620.
- Profile-summary commit `243a4ec` passed hosted CI: https://github.com/Lelekhoa1812/CVA/actions/runs/51679125725. At that baseline the [synthetic grounding probe](cv-assistant/evals/grounding-proof-probe.md) reproduced publication of two unsupported modifiers when a fake proof response incorrectly approved them. The owner chose conservative restoration; see GOAL for the resume implementation and remaining cover-letter work. The probe makes no claim about live model error rates.
- Resume grounding commit `fc8c945` passed hosted CI: https://github.com/Lelekhoa1812/CVA/actions/runs/51726726212. The follow-on letter change addresses the independently repeated synthetic monthly-claim case for selected English personal clauses; see GOAL for its limits and the separate no-model multilingual proof finding.
- Cover-letter specificity commit `b869afc` passed hosted CI: https://github.com/Lelekhoa1812/CVA/actions/runs/51728533540. The next slice addresses the independently reproduced no-model Spanish publication case with conservative cited-source fallback; see GOAL for its limits.
- A separate [synthetic grounding matrix](cv-assistant/evals/grounding-matrix.md) records object, result and manner misses and two unnecessary restorations under a deliberately wrong fake proof response. See GOAL and the captured baseline before changing the source checks.
- Letter proof-outage commit `2e584bd` passed hosted CI: https://github.com/Lelekhoa1812/CVA/actions/runs/51775181903. The latest resume refinement addresses the matrix's two valid paraphrase false flags; the three unsupported-detail misses remain open.
- The [independent 24-case grounding diagnostic](cv-assistant/evals/grounding-heldout.md) rejected a strict lexical prototype and records current-check misses under deliberately false proof. It is no longer an untouched validation set; use fresh cases before accepting a broader guard.
- Event-time commit `6f9c783` passed hosted CI: https://github.com/Lelekhoa1812/CVA/actions/runs/51880367152. Its bounded check addresses the diagnostic's before/after reversal in resume and letter synthetic PDFs.
- Attribution commit `45f2cf8` passed hosted CI: https://github.com/Lelekhoa1812/CVA/actions/runs/51881722687. Its bounded check restores cited wording in tested team-to-individual and reversed helper-role cases; see GOAL for remaining gaps. A follow-up narrows an unrelated negation false restoration and records the corrected scope of a helper-only probe.
- Negation-boundary commit `f14808c` passed hosted CI: https://github.com/Lelekhoa1812/CVA/actions/runs/51882604386. The [Vietnamese PDF smoke evaluation](cv-assistant/evals/vietnamese-pdf.md) is a portable, limited one-fixture check; broader script and accessibility coverage remain open.
- Approval-duty commit `4489bcc` passed hosted CI: https://github.com/Lelekhoa1812/CVA/actions/runs/51885087518. See GOAL for bounded grounding checks, their synthetic-only evidence and open semantic gaps.
- Approval-pronoun commit `b465bfc` passed hosted CI: https://github.com/Lelekhoa1812/CVA/actions/runs/51885685247. The independently drafted [attribution challenge](cv-assistant/evals/attribution-challenge.md) shows five of eight unsupported rewrites still pass the deterministic check; preserve the distinction between this diagnostic and live-model or PDF publication rates.
- Inverse-attribution commit `f8280ca` passed hosted CI: https://github.com/Lelekhoa1812/CVA/actions/runs/51935777186. The passive-actor follow-up and its remaining limits are recorded in GOAL.
- Passive-actor commit `e145ac6` passed hosted CI: https://github.com/Lelekhoa1812/CVA/actions/runs/51937062833. Its checks are bounded; the independently drafted attribution challenges show substantial remaining gaps and are linked from GOAL.
- Coordinated-action commit `aef0809` passed hosted CI: https://github.com/Lelekhoa1812/CVA/actions/runs/51938280721. See the experimental [flow-order evaluation](cv-assistant/evals/flow-order-probe.md) for the next PDF quality investigation and its unimplemented renderer-mapping work.
- Flow-order evaluation `2b99b0e` passed hosted CI: https://github.com/Lelekhoa1812/CVA/actions/runs/51940781443. Its substring oracle has a reproduced false-reversal case and must not be used as a product gate. A user-facing warning prototype is isolated pending a reliable leaf identity and the owner's publication choice.
- Cover-letter proof coverage commit `960c264` passed hosted CI: https://github.com/Lelekhoa1812/CVA/actions/runs/52093448084. It retries incomplete or contradictory indexed proof responses and uses the existing conservative fallback if both attempts fail. See GOAL for the independently reproduced synthetic publication case and remaining semantic limits.
- Proof budget commit `d2ec856` passed hosted CI: https://github.com/Lelekhoa1812/CVA/actions/runs/52095257100. It charges each logical proof part and retry; GOAL records the separate claim-check reservation, provider failover and post-reservation cancellation limits.
- Resume proof coverage commit `98e142a` passed hosted CI: https://github.com/Lelekhoa1812/CVA/actions/runs/52096616450. It rejects duplicate or malformed indexed proof rows and falls back to cited wording when retries fail. The subsequent [no-claim diagnostic](cv-assistant/evals/letter-no-claim-diagnostic.md) records a distinct, still-open semantic failure and a rejected candidate.
- Latest round (`5eec520`): each rewritten resume line is fact-checked (`proveLines` in `cv-assistant/src/lib/documents/letter.ts`), "did not ... but I did" sentences are no longer exempt, and the reply says when most of a draft was thrown out (`run.ts`).
- Round before (`9468cf6` and earlier): resume per job, no-reply flags, compare offers, reader preview, save from other sites, stalled-run and keyboard fixes.
- Earlier: one-column and Word copies, edit words on the page, photo, copy a style, Apply for me on tracked jobs, What is working, calendar reminders, interview practice, job alerts.
- `CRON_SECRET` is set in production; the sweep runs every 15 minutes (seen answering 202).
- Local branch `wip/gap-features-2026-12-23` is an old snapshot from a pause. Its work has since shipped.

## 3. Key Decisions & Rationale
- NVIDIA first, Matilda as second draft: the user's choice.
- The sweep never approves or submits an application.
- Facts come from the profile; code and a second model check the writing, because warnings alone let claims through.

## 4. Failed Attempts & Gotchas
- A general "are these claims supported" warning on resumes gave a false positive and fixed nothing. Line-by-line proof replaced it.
- The proof model can mark a weak sentence as supported. The word-overlap backstop lets some through.
- Small embellishments remain: an independent reader found 3 in 5 live documents (current work said to cover "health and finance", "retail stores", "monthly" information).
- A heavily cut letter falls back to profile lines and reads stiffly. In `factParagraphs` (`content.ts`), stem matching can put a casual job first ("contract" matching "contractors").
- NVIDIA models often do not answer in time, so a ready-made design is still possible. A very full one-page resume drops lines.
- Names in Chinese and other scripts the fonts lack cannot be printed. Logging out does not revoke the token. Rate limits are per server instance.
- Not verified: signed-in use of the live site, the sweep finishing a real stalled run or alert, calendar links, the Word file in Microsoft Word, real application systems, the save bookmark on real job sites, a full keyboard pass at 375 px.
- Never test against the `MONGO_URI` in `cv-assistant/.env`: it is the live database. Use a throwaway local one (`TEST_MONGO_URI`).

## 5. Next Steps
1. Continue from [GOAL.md](GOAL.md). For overstating, start with `proveLines` and `proveLetter` in `letter.ts` and turn the three phrases above into synthetic offline fixtures.
2. User actions still open (remind, do not do): rotate the Gemini key that a test helper printed to local output (`GEMINI_API`; the app does not use that entry); replace NVIDIA keys 7, 8 and 9 (401); check Mistral credit (402); check Matilda and FreeRouter data terms.

Definition of done for a round: all `test:*` suites, `tsc` and CI pass, live documents checked by a reader that did not write them, deployed and smoke-checked signed out.

## 6. Relevant Files & Skills
- Inspect first: `cv-assistant/src/lib/documents/` (`run.ts`, `agent.ts`, `letter.ts`, `grounding.ts`), `cv-assistant/package.json` scripts.
- Research: `reports/Custom resume design agents.md`, `reports/CVA document and browser agents.md` (local, git-ignored).
- Test kit: `qa-run/tools/` (local, git-ignored); live check `qa-run/tools/live.cjs`.
- Skills to load for another round: `liam-skills:qa-tester`, `liam-skills:continuous-refine-loop`.
