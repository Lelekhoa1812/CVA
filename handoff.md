# Handoff: CV Assistant audit and refinement

_Written: 29 December 2026. This is the record of the session. For what to do next, read [takeover.md](takeover.md)._

**Start here:** the owner closed the goal without a production release. Verified work is on `origin/main`. The live site is disabled on Vercel (402), so none of it is in production.

## Update, 29 December (takeover round)

The owner reopened the work. Done and pushed: cut-wording notes, proof word-order fix, stricter letter repair, very-long-resume cuts, profile and job input checks, disabled and loading states, and a live proof eval in `cv-assistant/evals/grounding-live/`. Rows T-081 to T-083 in `cv-assistant/docs/mission-log.md`. The sections below describe the earlier close.

## 1. Goal & Scope

- Mission (owner, 28 December): audit and refine CV Assistant (`cv-assistant/`): platform gaps and features, resume and cover-letter PDF quality, and UI/UX inside `cv-assistant/DESIGN.md` and `PRODUCT.md`.
- Closed by the owner on 29 December. Later requests: hand over, build the two undecided items, clear immediate defects, write this file and `takeover.md`.
- Mission history and measurements: [GOAL.md](GOAL.md). Task rows: `cv-assistant/docs/mission-log.md` (up to T-080). Decisions: `cv-assistant/docs/decisions/0001`–`0007`.
- The earlier handoff that this file replaces is in git: `git show fd84f55:handoff.md`.

## 2. Current State & Changes Made

Latest work, newest first:

| Commit | Change |
| --- | --- |
| `fd84f55` | A cover-letter repair now says when it cuts wording (`src/lib/documents/grounding.ts:319`, note at `:388`); two-page stretch test; 15 lint warnings cleared; underscore rule in `eslint.config.mjs` |
| `347d5cb` | Short last page is spread out when coaching is off (`src/lib/resume/pdf-renderer.ts:703`, `:809`) |
| `a73ddb5` | Every API error body has `error` and `code` (`src/lib/http/error.ts`, `docs/api-reference.md`) |

Paths in that table are under `cv-assistant/`.

Earlier in the session (details in `GOAL.md` and the mission log): recovery and Try again across main journeys; Documents omitted-line preview; Resume Lab 9.5 / 7.5 pt floors, every skill printed and cuts named; job-linked documents; phone "See the page"; backup PDF cut notices, headline, languages, contacts and paper size; 44 px targets; contrast and error-state sweeps.

Verified on 29 December for `fd84f55`: all 13 local suites exit 0 (generate, documents, security, unit, search, ai, jev, auto-apply, jobs, cron, alerts, interview, ledger), resume render 20/20, lint 0 errors and 0 warnings, `tsc` 0 errors. CI passed for `a73ddb5` and `347d5cb`; `takeover.md` step 1 covers the later commits.

Git and environment:
- Branch `main`, pushed. `cv-assistant/graphify-out/` has uncommitted regenerated files and two dated folders. They are deliberately not committed.
- Disposable Mongo: container `cva-qa-mongo` (`mongo:7`) on `127.0.0.1:27099`.
- A `next dev` for `cv-assistant` is listening on `127.0.0.1:3011`. Port 3000 is a different project; leave it alone.

## 3. Key Decisions & Rationale

Owner confirmation rounds:

| Topic | Owner's answer |
| --- | --- |
| Recovery, fit preview, Resume Lab type size, job-linked documents, phone jump | Approved, in order |
| Parser-text view | Not approved |
| Per-source search retry | Built 30 December (T-090) |
| PDF design language | Keep the typed page plan and add bounded primitives; free HTML/CSS not adopted |
| Unchecked letter sentence with one cited source | Omit and explain (ADR 0005) |
| Resume Lab 38-skill cap and silent cuts | Print every skill and name what is cut (ADR 0007) |
| Backup PDF headline | Print the headline |
| Backup PDF paper size | Use the chosen paper size |
| Production | First "promote", later "close" the goal without it |
| API error format | Add a stable `code`, keep `error` as the message (replaces the earlier RFC 9457 idea) |
| Short last page | Spread the spacing on the last page only, with no new text |

Also in force (ADRs 0002–0006): original wording is preferred when a rewrite cannot be checked; page measurement gates publication and vision review is advisory; Resume Lab fits by spacing and dropping items, not by shrinking type.

## 4. Session Behaviours

Standing rules the owner set:
- Confirm new features, renderer changes and user-facing design changes with the structured question tool. Keep approved work moving while waiting.
- Subagents use Claude Haiku 5.5 (`claude-haiku-5-5`) only. Never enable fast mode. (Owner, 29 December; replaces the earlier `grok-4.7-high` rule.)
- Commit and push verified work to `origin/main` straight away. Production promotion and signed-in live checks need their own confirmation.
- Local QA uses synthetic data and the disposable database. Never load `MONGO_URI` from `cv-assistant/.env`. Live model calls stay off unless the owner authorizes them.
- Never print or reuse keys, or the throwaway QA account password.
- Testers observe; the lead edits and publishes.

How the work was run: graphify CLI before reading code (`graphify query|path|explain`, then `graphify update .`); failing test first for behaviour changes; continuous-refine-loop journals in `.goal-loop/` (git-ignored); path-limited `git add`; no agent attribution in commits. The owner's computer restarted several times; interrupted work was restored each time.

Secrets: the owner pasted a FreeRouter key into chat. It was not used or saved. Owner: no rotation needed (29 December).

## 5. Failed Attempts & Gotchas

- The sole-source matcher prototype must not ship (`cv-assistant/evals/source-replacement-held-prototype.md`).
- A `sed` import insert once added an import after every line. Edit imports with an exact-match replace.
- `test:jobs` and `test:ledger` exit 1 without `TEST_MONGO_URI`.
- `npm run test:documents` takes several minutes and prints no single total line; check the exit code.
- A claim earlier on 29 December that the two-page stretch had been checked was wrong (the sample was one page). It has since been checked and covered by a test.
- `rememberRetry` / `setRetryNotice` must store the retry function with an updater.
- The tooling can add a `Co-authored-by` trailer to commits. `b2258d2`, `347d5cb`, `fd84f55` and `6eaf1e0` carry one and are pushed. Run `git log -1 --format=%B` before every push. Do not rewrite `main` without the owner's approval.

Known limits (changing them needs a decision):
- The stretch is modest: about 0.1 to 0.15 more page fill; the rail styles (3 and 5) gain least on one page. Lines inside tinted boxes do not move.
- The backup PDF sends no coaching flag, so it is stretched too.
- The error-code static scan only reads flat `NextResponse.json({...})` literals. The runtime check calls routes without a session, so it does not reach every error path.

Unverified:
- The new letter-cut note has a unit test but has not been seen in the browser.
- The last dead-code cleanup (Profile, Auto Apply) was not browser-checked.
- Signed-in behaviour in production.

## 6. Relevant Files & Skills

- Inspect first: [takeover.md](takeover.md), `GOAL.md`, `cv-assistant/docs/deployment.md`, `cv-assistant/docs/testing.md`.
- Code: `cv-assistant/src/lib/resume/pdf-renderer.ts`, `cv-assistant/src/lib/documents/`, `cv-assistant/src/lib/http/`.
- Past chat: transcript `7408b760-0d2f-4107-af77-5ad450fe29e3`.
- Skills: ask-before-deciding, qa-tester, verification-before-completion, git-commit-hygiene; frontend-skill or impeccable for UI work.
