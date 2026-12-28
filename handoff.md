# Handoff: CV Assistant audit and refinement

_Written: 29 December 2026. Focus for next session: continue the durable GOAL mission._

**Start here:** [GOAL.md](GOAL.md) is the current mission. This checkout is `main` at `5aefa32`. The previous handoff (24 December, production `5eec520`) is stale. Another agent has not landed a newer commit.

## 1. Goal & Scope
- Keep auditing CV Assistant, above all custom resume and cover-letter PDFs, platform gaps, and UI/UX.
- Confirm new features and user-facing design changes with the owner. Use `grok-4.7-high` subagents. Never enable fast mode.
- Commit and push verified work to `origin/main`. Do not promote production without a separate confirmation.
- App in `cv-assistant/`. Live site recorded earlier: https://cva-pi.vercel.app. Pushing does not deploy.

## 2. Current State & Changes Made
- HEAD `5aefa32` records the held letter source-matching prototype. Later commits after `5eec520` include proof-budget accounting, resume proof coverage, cancellation during publication, and source-replacement diagnostics.
- Documents still designs with a typed page plan, Chromium print, and measured PDF checks. Resume Lab still prints five pdf-lib templates.
- Owner 28 December answers: work all approved items in order. Approved recovery, fit preview, Resume Lab type, job-linked documents, phone jump. Typed plan stays; UI stays inside DESIGN.md. QA is local synthetic only. ADRs in `cv-assistant/docs/decisions`.
- The approved queue is implemented in the working tree: recovery Try again on the main journeys, Documents omitted-line preview, Lab 9.5 / 7.5 pt floors, `GET /api/documents?leadId=`, phone “See the page”. Two-column reading order is gated page by page. Auto Apply GET carries on a silent run after the sweep window. Home loads the paged tracked-job history. OCR caps the real upload size. Middleware fails closed. Unchecked letter sentences are omitted when overlap does not choose a sole cited source. Local suites and browser checks have run. Commit and push still need git.
- Git/environment: branch `main`. Graphify rebuilt 29 December 2026: 4433 nodes, 12513 edges, 171 communities.
- Bounded typed-plan quality floors are in source: ATS one column, no artwork, 12.7 mm margins; Harvard equal margins of at least 19.05 mm; languages as a line, list or tags. Fit cannot cross those margin floors. A later two-column request drops the floor. Phone See the page at 390 and 320 cleared the sticky header. Library and workspace name the linked job.
- CV Assistant QA is on `http://127.0.0.1:3011`. Disposable Mongo `mongo:7` is on `127.0.0.1:27099`. Never load live `MONGO_URI`.
- Login measured at 1440, 390 and 320: no overflow, controls at least 44 px. A 401 now says “Check the username and password, then try again.”
- UI reviewer follow-up patched remaining recovery copy, empty-state next steps, login danger tokens, and 44 px Auto Apply import / Settings download / offers links.
- Signed-in empty journeys on a throwaway local account: Home, Find jobs, My jobs, Documents, Resume Lab, Cover letter, Profile, Settings, Auto Apply and New jobs at 1440 and 390 had no overflow and no non-checkbox control under 44 px. Home at 320 also had no overflow.
- Mongo suites against 27099 passed: jobs, interview, alerts, cron, ledger, Documents extras and Documents runs. Iteration 5: Documents render 19/19, cron including Auto Apply GET rescue, Auto Apply unit 67/67, job history 1051. Home at 1440 and 390 requested `/api/jobs?history=1&scope=tracked`, showed the saved Harbourline job, no overflow, no control under 44 px. TypeScript passed. ESLint passed. Git commit and push are still blocked.
- A designed resume now exists on the throwaway account. Job page listed it at 1440, 390 and 320. See the page at 390 and 320 jumped to the preview. The omitted-line panel listed a dropped Tidewatch sentence, and stayed empty when the published bullet still told both source sentences. The version list now also names a skill, study, language or summary that is no longer on the page. Taking Docker off the stored QA content listed it at 1440, 390 and 320 in light and dark; the stored content was then restored.
- Remaining Lab risks: 38-skill cap, truncate fallback, coaching-off sparse last page. A 42-skill style3 render printed Skill number 38 and dropped 39 to 42. SourceRail chips now use status tokens. Edit words overlay hits on the QA resume measured 44 px at 1440 and 390 in light and dark; printed rings stayed on the words. Dark mode at 1440 and 390 was measured on Profile, Documents and Find jobs. Middleware fail-closed is covered by a thrown-cookie test.
- A job or project keeps its bullet even when it has only one line. The throwaway QA resume was reprinted as version 3 without a model; Freightwise and Tidewatch now show disc markers, and the original wording was restored. Content tests 89/89. Documents suites 254/254.
- After an ended session, Profile Save and Enhance now say “Your session has ended. Sign in, then try again.” rather than Unauthorized or a generic rewrite failure. Measured at 1440 and 390 in light and dark. The API 401 body is unchanged.
- After an ended session, Documents Photo now says “Please sign in again.” Dialogs portal to the page body, so Photo, Copy a style and Rename sit above the preview at 1440, and Sign in stays on top at 390. Measured at 1440 and 390 in light and dark.
- Reader preview has a 44 px Close control. Dialog corners measure 16 px. Harvard fit keeps equal margins. Profile validation does not keep a stale Try again. Chat suggestions have no gradient mask. Control corners that used `rounded-lg` measure 12 px. Documents 254/254.
- Shared secondary Button fills are solid. Rename Cancel measured solid at 1440 and 390 in light and dark, height 44, radius 12.
- Resume Lab preview Card, unselected Find jobs chips, `surface-subtle` rows, Auto Apply stepper buttons and Cover letter disclosures now use solid fills. Card corners measure 16 px.
- Failed Documents PDF, Word, Settings export and calendar file downloads now stay on the page with “Please sign in again.” and Try again. Signed-in downloads still returned 200. Cover letter export maps a dropped connection. Profile load keeps the mapped failure sentence. Content tests 89/89. Input tests 12/12.
- Cover letter result-well measures 16 px. Brand uses Manrope. TracePanel is no longer a nested panel. Search keeps the earlier list until a new search yields a result or finishes, restores it on cancel or failure, and a no-match empty state offers Change the search. Remaining selected, warning and status fills measured solid at 1440 and 390 in light and dark. Graphify after this slice: 4433 nodes, 12514 edges, 165 communities.
- Not-found and error panels measure 16 px at 1440 and 390 in light and dark. The phone search bar measures 16 px. Search platforms, document suggestions, Resume Lab colours and Review Re-prepare measure 12 px. The Apply for me no-link alert is solid and still says how to recover. The Find jobs extra-questions error panel measures 16 px at 1440 and 390 in light and dark. Documents 254/254.
- Skipped Auto Apply match rows no longer dim to opacity 0.7. Light muted company text had measured 3.3:1. After the change, match-row muted text and chips measured 6.58:1 in light at 1440, 390 and 320. The Skipped chip still marks the row. Auto Apply 67/67. Documents 254/254. Resume render 12/12.
- The Resume Lab destructive badge now uses a solid fill. Light contrast rose from 3.64:1 to 7.25:1; dark from 4.15:1 to 6.64:1. The Apply for me no-link alert, Profile unsaved bar and Edit words bar now measure 16 px at 1440 and 390 in light and dark. Auto Apply 67/67. Documents 254/254. Resume render 12/12.
- The login ended banner, cover letter review warning, saved search rows, Resume Lab sample well, Resume Lab preview iframe and Documents reader text well now measure 16 px at 1440 and 390 in light and dark. Recovery copy stayed. The QA reader still said every checked sentence reads in one piece. Auto Apply 67/67. Documents 254/254. Resume render 12/12. Search 17/17.
- Remaining selectable, nav, stepper and disclosure controls now measure 12 px. Disabled Generate, Search, Send and Approve keep undimmed text: light 6.14:1, dark 10.85:1. The Documents chat bubble measures 16 px on every corner. Recovery copy stayed. Auto Apply 67/67. Documents 254/254. Resume render 12/12. Search 17/17.
- A fresh audit after that slice measured Home, Find jobs, My jobs, Auto Apply, Documents, Resume Lab, Cover letter, Profile, Settings and the job page at 1440 and 390 in light and dark. SourceRail progress copy at opacity 0.8 still measured 8.05:1 light and 11.39:1 dark. Settings download failure stayed on the page with Try again. The QA PDF still returned 200. No new in-scope recovery, DESIGN.md or PDF defect was found. Lab 38-skill cap, truncate, coaching-off autoFit, mid-token wrap, overlap matcher and error JSON stay owner-gated.
- A later audit remasured remaining surfaces at 1440, 390 and 320 in light and dark: not-found, login ended, jobs/save, search/new, offers, outcomes, Home, Documents, Reader preview, Edit words, and Apply for me on a job with no link. Panels measured 16 px, controls 12 px and 44 px, and the no-link recovery stayed on the page. Production build exited 0. Auto Apply 67/67. Documents 254/254. Resume render 12/12. Search 17/17. No new in-scope defect. Git status now works.

## 3. Key Decisions & Rationale
- Typed page plan stays the Documents design language. Why: free HTML previously lost text or overflowed; see `layout.ts` comments.
- Measurement gates publication; vision review is advisory. Why: `checks.ts` notes vision models miss layout faults.
- Sweep never submits an application. Facts come from the profile.
- Resume Lab body floor 9.5 pt; fit by spacing and dropping items, not by shrinking type.

## 4. Failed Attempts & Gotchas
- Held sole-source matcher must not ship. It missed related cases. See `cv-assistant/evals/source-replacement-held-prototype.md`.
- Product letter repair no longer substitutes a sole cited sentence unless overlap already chooses it. `sourceReplacement(..., allowSingle=true)` remains only as a diagnostic of the former path.
- Flow-order substring oracle is not a product gate.
- Never test against the live `MONGO_URI`. Use a throwaway local database.
- Unverified until suites run: signed-in live use, browser measurements at 320/390/1440, full test suites, CI on the next commit.
- The Resume Lab rail test still requires `Skill number 38` after the type floor rose. If that fails, keep skills printed without shrinking below 9.5 pt.
- `rememberRetry` / `setRetryNotice` must store the retry function with an updater, because React treats a function argument as an updater.

## 5. Next Steps
1. Commit and push verified work to `origin/main`. Git status now works.
2. Do not create another designed document unless QA Next is restarted without live model keys. Live models stay off unless the owner authorizes them.
3. If the rail 38-skill test fails, keep every skill on the two pages without shrinking body type. Renderer changes still need owner confirmation.
4. Two-column reading order is gated page by page. Auto Apply GET carries on a silent run after the sweep window. Home loads the paged tracked-job history. OCR caps the real upload size. Middleware fails closed. Letter sole-source substitution is stopped. Bounded typed-plan quality floors are in source. The omitted list names a dropped skill, study, language or summary. Phone See the page shows before the first version. Edit words overlay hits are at least 44 px. A one-line job or project keeps its bullet. An ended session on Profile and Documents Photo tells the person to sign in. Dialogs open above the page preview. Reader preview has a Close control. Harvard fit keeps equal margins. Failed file downloads stay on the page with Try again. Search keeps the earlier result. Remaining selected and status fills are solid. Not-found panels, the phone search bar and action controls now match DESIGN.md corners. The Apply for me no-link alert is solid. Skipped Auto Apply match rows keep 4.5:1 text. The Resume Lab destructive badge is solid and above 4.5:1. The Apply for me alert, Profile unsaved bar and Edit words bar measure 16 px. The login ended banner, cover letter warning, saved search rows, Lab sample and preview wells, and Documents reader text well measure 16 px. Remaining selectable, nav, stepper and disclosure controls measure 12 px. Disabled controls keep undimmed 4.5:1 text. The Documents chat bubble measures 16 px. A later audit found no remaining in-scope recovery, DESIGN.md or PDF defect. Update this handoff with the commit and CI result.

Definition of done for a round: relevant `test:*` suites, `tsc`, lint and CI pass; live documents checked by a reader that did not write them when a document change ships; deployed only after the owner confirms promotion.

## 6. Relevant Files & Skills
- Inspect first: `cv-assistant/src/lib/documents/`, `cv-assistant/src/app/page.tsx`, `cv-assistant/src/lib/resume/pdf-renderer.ts`, `cv-assistant/docs/features/documents.md`, `cv-assistant/docs/decisions/`.
- Skills: continuous-refine-loop, qa-tester, ask-before-deciding, frontend-skill, impeccable.
