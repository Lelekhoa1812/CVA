# CV Assistant continuous audit and refinement

Keep auditing CV Assistant and ship verified improvements. **The owner closed this goal on 29 December 2026.** The text below is its record. For the current state read [handoff.md](handoff.md); for what to do next read [takeover.md](takeover.md).

_Updated: 29 December 2026. Source of truth for this checkout: `main` at `fdf5a9f` (matches `origin/main`). The 28 December approved queue and later DESIGN.md slices are on `origin/main`. A fresh audit after that ship found no new in-scope recovery, DESIGN.md or PDF defect._

## Mission

1. Find gaps across the platform, propose features, and confirm product choices with the owner before building them.
2. Keep raising resume and cover-letter PDF quality: custom layout and theme, visual checks, no invented claims.
3. Refine UI/UX measurements and usability inside the existing [product](cv-assistant/PRODUCT.md) and [design](cv-assistant/DESIGN.md) rules.

The mission ran until the owner closed it. A passing cycle closes its own journal. Do not treat current quality as good enough without fresh pressure tests.

## Standing rules

- Confirm new features, a renderer change, or a user-facing design change with the structured question tool. Keep already-approved independent work moving while waiting.
- Subagents use Claude Haiku 5.5 (`claude-haiku-5-5`) only. Never enable fast mode. (Owner, 29 December; replaces the earlier `grok-4.7-high` rule.)
- Commit and push verified changes to `origin/main`. Production promotion and signed-in live smoke stay a separate confirmation. Follow [cv-assistant/docs/deployment.md](cv-assistant/docs/deployment.md).
- Local QA uses synthetic data and a disposable loopback database. Never load `cv-assistant/.env` `MONGO_URI` into local QA.
- Live model calls stay off unless the owner authorizes them.
- Testers observe. The lead edits and publishes.
- Each slice runs the continuous-refine-loop stages and records ADR / DoD / TODO evidence. Do not stop a slice early while a measured defect from that slice remains.

## Confirmed scope still in force

These owner choices from earlier rounds remain unless this session changes them:

- Compare the typed page plan and Chromium renderer with an extended typed spec and constrained HTML/CSS, using the same frozen synthetic cases. Do not adopt a new renderer without a later owner choice.
- Job history: search all tracked jobs and offers; label the 200-item Found view as recent.
- Keep unversioned profile saves compatible and warn when no revision is supplied.
- When a rewritten claim cannot be reliably corroborated, prefer original wording and explain the substitution.
- When an unchecked letter sentence has no reliable match to its sole cited profile sentence, omit it and explain why.
- PDF pagination: modest tightening first; a clean section break when two pages read better.
- API audit baseline for this round is `5aefa32`. Compatibility standard: current API contract. Error proposals: RFC 9457.

### 28 December owner answers

- Work on all approved items, in order, at the highest quality measurements.
- Approved: silent-failure recovery; Documents fit preview; Resume Lab type size; job-linked documents; phone “See the page” jump.
- Not approved: parser-text view; per-source search retry.
- PDF layout: keep the typed page plan and add bounded primitives.
- UI: recovery, tap targets and token drift inside DESIGN.md after browser measurement.
- QA: local app, synthetic data, disposable loopback database.
- ADRs: `cv-assistant/docs/decisions`.

## Workstreams

| Workstream | Evidence and next action |
| --- | --- |
| PDF generation and agent | Documents uses a typed page plan, Chromium print, and measured PDF checks. Two-column reading order is gated page by page. Bounded quality floors are in source: ATS one column and 12.7 mm margins, Harvard equal 19.05 mm margins, languages as a line, list or tags. A one-line job or project keeps its bullet. Resume Lab body floor is 9.5 pt and contact floor is 7.5 pt in source. Next: a later owner choice before any renderer change. Measurement stays the publish gate; vision stays advisory. |
| Platform, API and architecture | Home loads tracked jobs through the paged history list. Auto Apply GET carries on a silent run after the sweep window. OCR now caps the real upload size. Middleware fails closed. Every API error body now has `error` and `code` (`a73ddb5`). |
| UI and usability | Recovery, 44 px tap targets and omitted-line preview are in source. Phone See the page now clears the 57 px sticky header at 390 and 320, including before the first version. The library and workspace name the linked job. Login, empty journeys, the designed document workspace, job page and profile were measured in light and dark. SourceRail chips now use status tokens. Edit words overlay hits are at least 44 px; the printed-line ring stays on the words. An ended session on Profile and Documents Photo now tells the person to sign in. Dialogs open above the page preview. Failed Documents, Settings and calendar downloads now stay on the page with a recovery sentence and Try again. Cover letter result-well measures 16 px. Brand uses Manrope. TracePanel is no longer a nested panel. Search keeps the earlier list until a new search yields a result or finishes. Remaining selected, warning and status fills now measure solid at 1440 and 390 in light and dark. Not-found and error panels measure 16 px. Action and toggle controls measure 12 px. The Apply for me no-link alert is solid. The Find jobs extra-questions error panel measures 16 px. Skipped Auto Apply match rows no longer dim text below 4.5:1. The Resume Lab destructive badge uses a solid fill and measures at least 6.64:1. The Apply for me no-link alert, Profile unsaved bar and Edit words bar measure 16 px. The login ended banner, cover letter review warning, saved search rows, Resume Lab sample well, Resume Lab preview iframe and Documents reader text well measure 16 px. Remaining selectable, nav, stepper and disclosure controls measure 12 px. Disabled controls keep undimmed text at least 6.14:1. The Documents chat bubble measures 16 px on every corner. A fresh audit after that slice found no remaining in-scope recovery, DESIGN.md or PDF defect at 1440 and 390 in light and dark. A later audit after continue-18 remasured remaining surfaces, including not-found, login ended, jobs/save, search/new, offers, outcomes, Reader preview and Edit words, at 1440, 390 and 320 in light and dark, and found no new in-scope defect. Verified work is on `origin/main`. A fresh audit after that ship remasured the main journeys at 1440, 390 and 320 in light and dark and found no new in-scope defect. Remaining: owner-gated Lab renderer and overlap matcher. Error JSON is done (`a73ddb5`). |

## Approved queue

| Order | Item | Status |
| --- | --- | --- |
| 1 | Silent-failure recovery on Home, Search, Cover letter, Settings, `/jobs/save` | implemented; signed-in recovery copy measured |
| 2 | Documents fit preview of omitted lines | implemented; dropped source lines listed beside the page; merged rewrites are not treated as missing; a dropped skill, study, language or summary is listed the same way |
| 3 | Resume Lab body type floor 9.5 pt | implemented; the 38-skill cap and truncate fallback were closed by the owner's hold answer (every skill prints) |
| 4 | Job-linked resume and letter documents | job page listed the linked resume at 1440, 390 and 320 |
| 5 | Phone “See the page” jump on Documents | measured at 390 and 320; heading sat below the 57 px sticky header; the jump also shows before the first version |
| Later | Bounded typed-plan primitives; two-column reading-order gate; Auto Apply stall recovery | two-column page order, Auto Apply GET rescue and bounded quality floors are in source |
| Hold | Parser-text view; per-source search retry; free HTML/CSS; production promotion | not approved this round |

## Open grounding work

- Unchecked letter sentences no longer take a sole cited profile sentence unless overlap already chooses it. The held prototype must not ship (`cv-assistant/evals/source-replacement-held-prototype.md`).
- Replacement now needs three shared words, or two that are most of the sentence. On the labelled sets 5 of 27 unrelated cases are still swapped, so the gap is smaller, not closed.
- Live proof eval (`cv-assistant/evals/grounding-live`, 29 December): after the word-order fix, 0 of 132 runs wrong on 44 self-labelled single-sentence cases, including "no claim", actor, object and multilingual ones. Independently labelled and multi-sentence cases are not yet tested.

## PDF milestone checks

- Freeze versioned synthetic profiles, expected content, design briefs and scoring before comparing renderers.
- Assert must-keep fields appear once in canonical content and extracted PDF. Record intentional cuts as a user-visible outcome.
- Gate page size and count, overflow, clipped and hidden text, overlap, minimum print size and contrast. Check every page raster. Independent visual reader for brief fulfillment.
- Interrupt a synthetic run after a persisted checkpoint and verify one published version, with the prior version recoverable.

## Cycle and release gates

1. Start from the current checkpoint, Git ref and approvals. Journal each slice under ignored `.goal-loop/`.
2. Investigate, Design, Implement, Execute, Test, Evaluate, Audit, Repair, Refine, Revalidate. QA findings stay candidates until a fresh reviewer reproduces them.
3. Before pushing app changes, run the offline CI-equivalent suites, TypeScript, lint and build. Verify CI on the pushed commit. Update this file and the handoff.
4. Report verified changes, measured results, skipped checks and the next approved slice.

## Resume point

- HEAD is the latest commit on `origin/main` (`git log -1`). Local `main` and `origin/main` match. The last product code commit is `949032f`. The product ship on production is still `7b9cba1`; production is disabled (see Remaining work).
- Graphify at `cv-assistant/graphify-out/` rebuilt 29 December 2026: 4433 nodes, 12513 edges, 171 communities.
- Local QA Next is on `http://127.0.0.1:3011`. Disposable Mongo `mongo:7` is running on `127.0.0.1:27099`. Do not load live `MONGO_URI`.
- Login at 1440, 390 and 320 px: no overflow, every control at least 44 px. A 401 now says “Check the username and password, then try again.” with Try again. Login error colours use the danger tokens.
- UI reviewer follow-up patched remaining recovery copy and empty-state next steps: Auto Apply fallbacks, profile save, Search extra questions, source-failure copy without per-source retry, Resume Lab / generate / profile / settings / new jobs / ActivityRail / Look and wording empty states.
- Signed-in empty journeys measured on a throwaway local account at 1440 and 390: Home, Find jobs, My jobs, Documents, Resume Lab, Cover letter, Profile, Settings, Auto Apply and New jobs had no overflow and no non-checkbox control under 44 px. Home at 320 also had no overflow. Auto Apply’s empty-profile import link is now 44 px.
- Mongo suites ran against 27099: jobs 40 PASS, interview/alerts/cron 32 PASS, ledger 17 PASS, Documents extras 10 PASS, Documents runs 54 PASS. TypeScript passed. ESLint passed with warnings.
- Iteration 5: Documents render 19/19 including the two-column page-order gate. Cron suite passed, including opening a silent Auto Apply run carrying it on. Auto Apply unit 67/67. Job history still reaches 1051 tracked jobs. Home at the signed-in QA account requested `/api/jobs?history=1&scope=tracked` and showed the saved Harbourline job.
- A designed resume on the throwaway account: job page listed it at 1440, 390 and 320. See the page at 390 and 320 jumped to the preview. The omitted-line panel listed a dropped Tidewatch sentence at 390, then stayed empty after the merged bullet was restored.
- Profile Remove buttons, draft cards, loading spinner, and Search extra-question errors now use DESIGN tokens. SourceRail chips use status tokens; composited contrast was at least 5.61:1 in light and 6.82:1 in dark. Profile, document and search at 1440 and 390 in dark had no overflow and no non-checkbox control under 44 px. EditWords overlays then measured 20 to 40 px because they followed printed lines; those hits were later raised to 44 px. Git commit and push were blocked by the host hook at that point; later commits are pushed. Lab 38-skill cap and truncate fallback were still open at that point (later closed; ADR 0007).
- Iteration 6: OCR reads a multipart upload up to the real byte cap. Middleware sends a failed guard to login for pages and `401` for API calls. Unchecked letter sentences no longer take a sole cited profile sentence unless overlap already chooses it. Documents suites 253 PASS. Signed-in OCR oversized upload returned 413. Git commit and push were blocked at that point.
- Iteration 7: middleware catch is covered by a thrown-cookie test. Lab with 42 skills then printed only 38 (the cap was later closed; ADR 0007). EditWords overlays on the QA resume then measured 23.9 to 48 px; those hits were later raised to 44 px. Document at 390 had no overflow.
- Bounded typed-plan quality floors are in source. Phone See the page at 390 and 320 cleared the 57 px header: heading top 76 px, scroll margin 64 px. Library cards name the linked job. Content tests 88/88, Documents suite 253/253 after the two-column repair, TypeScript passed. Git commit and push were blocked at that point.
- The version omitted list now names a skill, study, language or summary that is no longer on the page. On the throwaway QA resume, taking Docker off the stored content listed “Docker — less relevant to this job” at 1440, 390 and 320 in light and dark; restoring the content emptied the list. Git commit and push were blocked at that point.
- Phone See the page now shows before the first version. On a document with no page, the 44 px jump at 390 and 320 brought the empty preview into view and clear of the 57 px header.
- Edit words overlay hits on the QA resume measured 44 px at 1440 and 390 in light and dark. Printed rings stayed 9.6 to 48 px. A press on a short line opened that line. Documents suites 253/253. TypeScript and lint passed. Git commit and push were blocked at that point.
- A job or project now keeps its bullet even when it has only one line. A local reprint of the QA resume showed disc markers on Harbourline, Freightwise and Tidewatch. The throwaway document was reprinted as version 3 with the original wording restored. Content tests 89/89. Documents suites 254/254. TypeScript and lint passed. Git commit and push were blocked at that point.
- After an ended session, Profile Save, Import, Explore and Enhance now say “Your session has ended. Sign in, then try again.” The API 401 body is unchanged. Measured at 1440 and 390 in light and dark. Input tests 11/11. Security suite passed. TypeScript and lint passed. Git commit and push were blocked at that point.
- After an ended session, Documents Photo now says “Please sign in again.” Dialogs portal to the page body, so Photo, Copy a style and Rename sit above the preview at 1440, and the session Sign in box stays on top at 390. Measured at 1440 and 390 in light and dark. Input tests 11/11. TypeScript and lint passed. Git commit and push were blocked at that point.
- Reader preview now has a 44 px Close control. Dialog corners are 16 px. A Harvard page stays equal on all four sides while fit tightens, and a plan cannot turn that equality off. Profile validation no longer keeps Try again from an earlier action. A dropped connection says to check it and try again. Chat suggestions no longer use a gradient mask. The page preview fill is solid. Control corners that used `rounded-lg` now measure 12 px. Measured at 1440 and 390 in light and dark. Documents 254/254. Content tests passed. Input tests 11/11. TypeScript passed. Git commit and push were blocked at that point.
- Shared secondary Button fills are solid. Rename Cancel measured `rgb(18, 22, 38)` in dark and `rgb(255, 255, 255)` in light at 1440 and 390, height 44, radius 12. Documents 254/254. Content tests 89/89. Input tests 11/11. TypeScript passed. Git commit and push were blocked at that point.
- Remaining measured panel and control fills are solid. Resume Lab preview Card measured 16 px corners and a solid fill. Unselected Find jobs chips, `surface-subtle` rows, Auto Apply stepper buttons and Cover letter disclosures measured solid at 1440 and 390 in light and dark. Documents 254/254. Content tests 89/89. Input tests 11/11. TypeScript passed. Git commit and push were blocked at that point.
- Failed Documents PDF, Word, Settings export and calendar file downloads now stay on the page with “Please sign in again.” and Try again. Signed-in downloads still returned 200. Cover letter export maps a dropped connection. Profile load keeps the mapped failure sentence. Measured at 1440 and 390. Content tests 89/89. Input tests 12/12. TypeScript passed. Git commit and push were blocked at that point.
- Cover letter result-well measures 16 px. Brand uses Manrope. TracePanel is no longer a nested panel. Search keeps the earlier list until a new search yields a result or finishes, restores it on cancel or failure, and a no-match empty state offers Change the search. Remaining selected, warning and status fills measured solid at 1440 and 390 in light and dark. Content tests 89/89. Input tests 12/12. TypeScript passed. Git commit and push were blocked at that point.
- Not-found and error panels measure 16 px. The phone search bar measures 16 px. Action and toggle controls that were pills now measure 12 px. The Apply for me no-link alert measured solid at 1440 in light and dark, with recovery copy and 44 px controls. ReviewStep at 390 dark had no control under 44 px. The Find jobs extra-questions error panel measures 16 px at 1440 and 390 in light and dark. Documents 254/254. Git commit and push were blocked at that point.
- Skipped Auto Apply match rows no longer use opacity 0.7. Before the change, light muted company text measured 3.3:1 and a status chip 3.43:1. After the change, match-row muted text and chips measured 6.58:1 in light and 8.27:1 / 9.37:1 in dark at 1440, 390 and 320. The Skipped chip and Skipped filter still mark the row. Auto Apply 67/67. Documents 254/254. Resume render 12/12. Git commit and push were blocked at that point.
- The Resume Lab destructive badge now uses a solid surface-2 fill. Before the change, contrast measured 3.64:1 in light and 4.15:1 in dark. After the change, it measured 7.25:1 in light and 6.64:1 in dark at 1440 and 390. The Apply for me no-link alert, Profile unsaved bar and Edit words bar measured 12 px, then 16 px at 1440 and 390 in light and dark. Auto Apply 67/67. Documents 254/254. Resume render 12/12. Git commit and push were blocked at that point.
- The login ended banner, cover letter review warning, saved search rows, Resume Lab sample well, Resume Lab preview iframe and Documents reader text well measured 12 px, then 16 px at 1440 and 390 in light and dark. Recovery copy stayed. The QA reader still said every checked sentence reads in one piece. Auto Apply 67/67. Documents 254/254. Resume render 12/12. Search 17/17. Git commit and push were blocked at that point.
- A later audit after continue-18 measured remaining surfaces at 1440, 390 and 320 in light and dark: not-found, login ended, jobs/save, search/new, offers, outcomes, Home, Documents library and workspace, Reader preview, Edit words, and Apply for me on a job with no link. Panels measured 16 px, controls 12 px and 44 px, muted text stayed above 4.5:1, and the no-link Apply for me recovery stayed on the page. The QA PDF still returned 200. Production build exited 0. Auto Apply 67/67. Documents 254/254. Resume render 12/12. Search 17/17. No new in-scope recovery, DESIGN.md or PDF defect was found.
- Verified work is on `origin/main` at `7b9cba1`. CI succeeded: https://github.com/Lelekhoa1812/CVA/actions/runs/52334803726. Local CI-equivalent suites also passed, including Documents, jobs, cron and `npm audit --omit=dev --audit-level=high` with 0 vulnerabilities.
- A fresh audit after the ship remasured Documents, Cover letter, Resume Lab, Profile, Settings, Find jobs, My jobs, Auto Apply, Home, empty journeys, not-found, Reader preview, Edit words and no-link Apply for me at 1440, 390 and 320 in light and dark. Panels measured 16 px, controls 12 px and 44 px, and the QA PDF still returned 200. Auto Apply 67/67. Documents 254/254. Resume render 12/12. Search 17/17. No new in-scope recovery, DESIGN.md or PDF defect was found. QA Next was restarted after a stale `.next` cache from the earlier production build.
- A later pressure pass measured the Harbourline job page, the login ended banner, the Profile Paste dialog, Home and Profile at 320, and the QA PDF. Contact text measured 9.25 pt, body text at least 10.25 pt, and an unsigned PDF request returned 401. No new in-scope defect.
- A remaining-surface pass measured Cover letter, Find jobs, My jobs, Settings, Resume Lab, Auto Apply Review and Profile at 1440 light and 390 dark. Panels measured 16 px, controls 12 px and 44 px. No new in-scope defect.
- An empty-journey pass measured Compare offers, What is working, Save from other sites, New jobs, not-found, login ended in light, and the QA document workspace at 1440 light and 320 dark. Signed-in Word and one-column PDF copies returned 200. No new in-scope defect.
- A phone-preview pass measured the QA document workspace at 390 light and dark. See the page measured 44 px and 12 px, and Reader preview reported that every checked sentence reads in one piece. No new in-scope defect.
- A dialog pass measured New document, Add a job, Photo, Edit words, compare versions, Copy a style, the Resume Lab style picker, and dummy-password login recovery at 1440 light and 390 dark. Panels measured 16 px, controls 12 px and 44 px, and login still said “Check the username and password, then try again.” No new in-scope defect.
- A library-and-account pass measured Documents Rename and Delete, Settings, the no-link job, Auto Apply Brief and Review, the register form, and Home at 320. Panels measured 16 px, controls 12 px and 44 px, and no-link Apply for me still said how to recover. No new in-scope defect.
- A phone-and-reader pass measured Cover letter and Find jobs at 320, Profile at 390 dark, Auto Apply Matches, Reader preview, and not-found. Panels measured 16 px, controls 12 px and 44 px, and Reader preview reported that every checked sentence reads in one piece. No new in-scope defect.
- A job-and-lab pass measured the Harbourline job, Compare offers, What is working, Save from other sites, Resume Lab at 320, and the workspace Rename dialog. Panels measured 16 px, controls 12 px and 44 px, and the signed-in Word copy returned 200. No new in-scope defect.
- A jobs-and-settings pass measured My jobs at 320, New jobs at 390, Documents at 320, Settings at 1440, and Home at 1440 dark. Panels measured 16 px, controls 12 px and 44 px, and the one-column PDF returned 200. No new in-scope defect.
- A cover-and-apply pass measured Cover letter, Profile, Resume Lab, Find jobs, the Auto Apply Apply step, and login. Panels measured 16 px, controls 12 px and 44 px, and the empty Apply step still offered Go to Review. No new in-scope defect.
- A PDF-and-recovery pass measured the workspace and mobile menu at 390, the interview section, register, and unauthenticated PDF, Word and calendar. Panels measured 16 px, controls 12 px and 44 px, stored checks passed, and unauth downloads still said “Please sign in again.” No new in-scope defect.
- A contrast-and-calendar pass measured Home skip links and contrast, Cover letter at 390 dark, job date inputs, signed-in calendar recovery, Documents at 1440 dark, and Home at 390 dark. Panels measured 16 px, controls 12 px and 44 px, and measured text stayed above 4.5:1. No new in-scope defect.
- An ended-session pass measured the login ended banner, Compare offers, What is working, New jobs at 320, Settings at 320, and Resume Lab at 390. Panels measured 16 px, controls 12 px and 44 px, and the ended banner still said to sign in to go back. No new in-scope defect.
- A no-link recovery pass measured the no-link job, Find jobs at 390, Profile at 320, Auto Apply, the document workspace at 1440 dark, and Save from other sites. Panels measured 16 px, controls 12 px and 44 px, and no-link Apply for me still said how to recover. No new in-scope defect.
- A review-and-reader pass measured Auto Apply Review, Documents, My jobs, the Harbourline job, Resume Lab at 1440 dark, Cover letter at 320 dark, Home at 320, Settings at 390, Compare offers, not-found, Reader preview and login. Panels measured 16 px, controls 12 px and 44 px, and Reader preview still read the QA PDF in one piece. No new in-scope defect.
- A matches-and-workspace pass measured What is working at 1440 dark, New jobs, Profile at 390, Cover letter and Find jobs at 1440, Auto Apply Matches at 390 dark, register, Documents at 390 dark, and the workspace at 320. Panels measured 16 px, controls 12 px and 44 px, and empty states still offered the next step. No new in-scope defect.
- An ended-banner and Apply pass measured the login ended banner at 390 light, Cover letter at 390 light, Resume Lab at 390 dark, Profile at 1440 dark, Home at 1440 light, Settings at 1440 dark, Documents Rename at 390 light, and the Auto Apply Apply step at 390 dark. Panels measured 16 px, controls 12 px and 44 px, and the ended banner still said to sign in to go back. No new in-scope defect.
- An interview-and-preview pass measured the Harbourline interview section at 1440 light, calendar recovery, Find jobs at 390 dark, the document workspace Chat at 1440 dark, Edit words, Compare offers at 1440 dark, What is working at 390 light, Auto Apply Brief at 1440 light, Home at 390 dark, Resume Lab at 1440 light, See the page at 390 light, and login at 390 dark. Panels measured 16 px, controls 12 px and 44 px, empty states still offered the next step, and calendar recovery stayed. No new in-scope defect.
- A library-and-recovery pass measured Documents at 1440 dark, My jobs at 390, Cover letter at 1440 dark, Profile at 390 dark, Settings at 390 dark, not-found, register at 390 light, Save from other sites, New jobs, Reader preview, Auto Apply Review at 390, and QA No Link Role. Panels measured 16 px, controls 12 px and 44 px, empty states still offered the next step, and no-link Apply for me still said how to recover. No new in-scope defect.
- A home-and-lab pass measured Home at 390 dark, Resume Lab at 390 dark, Find jobs at 390 dark, Compare offers, What is working, the Harbourline interview section, calendar recovery, Edit words, the login ended banner, Auto Apply Brief and Apply at 1440 dark, and Profile at 320 dark. Panels measured 16 px, controls 12 px and 44 px, empty states still offered the next step, and the ended banner and calendar recovery stayed. No new in-scope defect.
- A library-and-register pass measured Documents at 1440 light, Settings at 1440 light, register at 390 dark, Cover letter, My jobs, Profile, not-found, Save from other sites, New jobs, Reader preview, Auto Apply Review and QA No Link Role at 390 light. Panels measured 16 px, controls 12 px and 44 px, empty states still offered the next step, and no-link Apply for me still said how to recover. No new in-scope defect.
- A home-and-interview pass measured Home, Resume Lab, Find jobs, Compare offers, What is working, the Harbourline interview section, calendar recovery, Edit words, the login ended banner and Profile at 1440 dark, and Auto Apply Brief and Apply at 390 dark. Panels measured 16 px, controls 12 px and 44 px, empty states still offered the next step, and the ended banner and calendar recovery stayed. No new in-scope defect.
- A library-and-preview pass measured Documents at 390 dark, Cover letter at 1440 light, Settings at 390 light, Profile at 320 dark, Auto Apply Matches at 1440 dark, the document workspace and phone preview at 320 dark, the login ended banner at 390 light, My jobs at 1440 light, and Resume Lab at 390 light. Panels measured 16 px, controls 12 px and 44 px, empty states still offered the next step, and the ended banner stayed. No new in-scope defect.
- A home-and-reader pass measured Home at 390 light, Find jobs at 1440 light, Compare offers and What is working at 390 dark, the Harbourline job at 1440 light, QA No Link Role at 1440 dark, Save from other sites and New jobs at 1440 dark, not-found and register at 1440 light, Reader preview at 1440 light, and Auto Apply Apply at 1440 light. Panels measured 16 px, controls 12 px and 44 px, empty states still offered the next step, and no-link Apply for me still said how to recover. No new in-scope defect.
- A settings-and-apply pass measured Settings, Cover letter, Profile, Resume Lab, Documents, Edit words, calendar recovery, Auto Apply Brief, Matches and Review, and the login ended banner at 1440 dark. Panels measured 16 px, controls 12 px and 44 px, empty states still offered the next step, and the ended banner and calendar recovery stayed. No new in-scope defect.
- A home-and-phone pass measured Home, Find jobs, Compare offers, What is working, the Harbourline job, QA No Link Role, Save from other sites, New jobs, not-found, the document workspace and phone preview, Reader preview, Auto Apply Apply, and register at 390 light. Panels measured 16 px, controls 12 px and 44 px, empty states still offered the next step, no-link Apply for me still said how to recover, and Reader preview still read the QA PDF in one piece. No new in-scope defect.
- A settings-and-apply pass at 1440 light measured Home, Settings, Cover letter, Profile, Resume Lab, Documents, Edit words, calendar recovery, Auto Apply Brief, Matches and Review, and the login ended banner. Panels measured 16 px, controls 12 px and 44 px, empty states still offered the next step, and the ended banner and calendar recovery stayed. No new in-scope defect.
- A home-and-phone pass at 390 dark measured Home, Find jobs, Compare offers, What is working, the Harbourline job, QA No Link Role, Save from other sites, New jobs, not-found, the document workspace and phone preview, Reader preview, Auto Apply Apply, and register. Panels measured 16 px, controls 12 px and 44 px, empty states still offered the next step, no-link Apply for me still said how to recover, and Reader preview still read the QA PDF in one piece. No new in-scope defect.
- A settings-and-apply pass at 1440 dark measured Home, Settings, Cover letter, Profile, Resume Lab, Documents, Edit words, calendar recovery, Auto Apply Brief, Matches and Review, and the login ended banner. Panels measured 16 px, controls 12 px and 44 px, empty states still offered the next step, and the ended banner and calendar recovery stayed. No new in-scope defect.
- Owner-approved holds closed: Resume Lab prints every skill (no 38 cap), names dropped items, trimmed bullet lines, a shortened summary and cut pages under the preview, and breaks long links after separators. Documents restores a rejected line from the original that shares its facts. Error format and sparse-page fill were left as they are.
- Resume Lab now prints every bullet line when the resume fits on two pages, and trims to the old 3 or 4 line limits only when it does not. A long boxed job in the Creative style continues onto the next page. Render 17/17, Documents 255/255.
- A long first item under a heading now starts on that page, and a job title is never left alone at the foot of a page. A 1,000-render check across the five styles found no overlap, off-page text or unnamed cut. Render 18/18, Documents 255/255.
- Cover letter export: a paragraph longer than a page was drawn off the page and lost, and a long company name ran over the letter. Text now flows across pages and the header panel grows. The printer moved to `cv-assistant/src/lib/resume/cover-letter-pdf.ts` so it can be tested.
- Documents templates: a long name and email collided in Ledger, and an unbroken word ran off every resume template. Words now wrap only when they would overflow, and Ledger's contact column is capped at 40%. Documents 256/256.
- Documents basic fallback (used when Chromium cannot start): it dropped jobs or lines from a long resume without saying, and a word wider than the page ran off the fallback letter. Cuts now show as a notice on the version, and long words wrap. Documents 257/257.
- Documents basic fallback: it now prints the languages chosen for that document (not the whole profile list) and says when a written headline is not shown. A test covers the cut notice after a hand edit. Documents 258/258. The owner then approved printing the headline: the shared pdf-lib renderer takes an optional pageHeadline that only this fallback sends.
- Documents basic fallback letter: it printed only email and phone. It now prints the same contacts as the designed letter (LinkedIn and website too), minus hidden ones. Documents 259/259.
- Documents basic fallback paper (owner approved): a US Letter resume printed on A4. The renderer now takes a paper size that only this fallback sends; Resume Lab ignores any sent by the browser. Documents 260/260.
- Document workspace at 390 px: Photo (39 px) and Word (35 px) were under the 44 px target, and Download PDF sat indented when it wrapped. All fixed and measured; desktop 1440 and the reader preview checked. Nine seed designs give correct Word copies.
- Phone-width sweep (390 px): 12 signed-in pages plus menus, dialogs and open sections measured. Only the job search All filter (42 px) was under 44 px; fixed. No sideways scroll. The hidden skip link is not a defect.
- Error states at 390 px with API requests blocked: all 14 signed-in routes stop loading and offer a retry (the save-from-other-sites page needs no data). Resume Lab's alert announced only its buttons to screen readers; it now says what failed.
- Production (checked 29 December): https://cva-pi.vercel.app returns 402 `DEPLOYMENT_DISABLED` (Payment required). The last production deployment is from 24 December (team liam-4657, project cva). The owner approved promoting `949032f` (CI passed), but nothing was deployed. Restore the Vercel account first, then: staged build, promote, signed-out and signed-in checks.
- Next action (handover, 29 December evening): see **Remaining work** below. Nothing unapproved has been built.

## Remaining work (handover)

Owner closed this goal on 29 December without production. Items 1 to 3 below are not done and are handed over; the goal is closed, not promoted.

Blocked on the owner:
1. **Production is disabled.** https://cva-pi.vercel.app returns `402 DEPLOYMENT_DISABLED` (payment required). The last production deployment is from 24 December on team `liam-4657`, project `cva`. Fix billing or the account there first.
2. **Promotion (approved on 29 December, not yet run).** Promote the latest `main` once its CI is green: staged build, promote, then signed-out checks (`/`, `/login`, and `/api/profile` returns 401). A signed-in smoke test needs the owner's own account, because the assistant has no production login.
3. **FreeRouter key:** the owner pasted it into chat. It was not used or saved. Owner: no rotation needed (29 December).

Owner decisions (done):
4. Done in `a73ddb5`: every API error body carries a stable `code` next to `error`, which keeps its message. The owner chose this option.
5. Done in `347d5cb`: with coaching off, a short last page gets wider gaps between blocks and slightly more line spacing. Words and page count do not change. Gains are modest (about 0.1 to 0.15 fill on short one-page resumes); the owner chose "stretch".

Held (do not build without approval):
6. Parser-text view, per-source search retry and free HTML/CSS. Parser view and search retry were explicitly not approved.
7. Grounding: replacement still picks some unrelated specificity cases, and the live eval cases are self-labelled. The owner authorized live model calls with the `.env` keys on 29 December.

Verified at handover: TypeScript 0 errors; lint 0 errors and 15 warnings at handover (cleared in `fd84f55`); Documents 260/260 at the last Documents change (`14c3cce`); CI green for `949032f`, which ran the full suite. The Resume Lab page change in `949032f` was checked with TypeScript and lint only, and CI covers the rest.

## Decision log

| ID | Status | Decision |
| --- | --- | --- |
| D-001 | accepted | NVIDIA first, Matilda as second draft. |
| D-002 | accepted | The sweep never approves or submits an application. |
| D-003 | accepted | Facts come from the profile; code and a second model check the writing. |
| D-004 | accepted | Documents designs with a typed page plan, not free HTML. |
| D-005 | accepted | 28 December: work all approved items in order. See `cv-assistant/docs/decisions/0001-28-december-owner-scope.md`. |
| D-006 | superseded | Originally: this mission uses `grok-4.7-high` subagents and never enables fast mode. Superseded 29 December: subagents use Claude Haiku 5.5 (`claude-haiku-5-5`) only. Fast mode stays off. |
| D-007 | accepted | Verified work may be committed and pushed to `origin/main` without a per-change ask. Production promotion still needs confirmation. |
| D-008 | accepted | Resume Lab body floor 9.5 pt. See `0002-resume-lab-type-floor.md`. |
| D-009 | accepted | Documents version summaries list omitted lines. See `0003-documents-omitted-preview.md`. |
