# Testing and quality guide

Run every command from `cv-assistant/`.

## Contents

1. [Quick reference](#1-quick-reference)
2. [How the tests run](#2-how-the-tests-run)
3. [Suites that need a database or a browser](#3-suites-that-need-a-database-or-a-browser)
4. [Continuous integration](#4-continuous-integration)
5. [Live scripts](#5-live-scripts)
6. [Letter evaluation](#6-letter-evaluation)
7. [What to run after a change](#7-what-to-run-after-a-change)
8. [Manual checks](#8-manual-checks)
9. [What is not covered](#9-what-is-not-covered)

## 1. Quick reference

| Command | Files | Needs |
|---|---|---|
| `npm run lint` | Whole project | Nothing |
| `npx tsc --noEmit` | Everything except `tests/` | Nothing |
| `npm run test:unit` | `tests/career/run-tests.ts` | Nothing |
| `npm run test:search` | `tests/search/run-tests.ts` | Nothing |
| `npm run test:ai` | `tests/ai/run-tests.ts` | Nothing |
| `npm run test:auto-apply` | `tests/auto-apply/run-tests.ts`, `tests/auto-apply/run-letter-tests.ts`, `tests/generate/letter-guard-tests.ts` | Nothing |
| `npm run test:generate` | Every file in `tests/generate/` | Nothing |
| `npm run test:security` | The suites listed in `tests/security/run-tests.ts` | Nothing |
| `npm run test:jev` | `tests/jev/jev-tests.ts`, `tests/jev/profile-tests.ts` | Nothing |
| `npm run test:cron`, `test:alerts`, `test:interview` | `tests/cron/`, `tests/search/alerts-tests.ts`, `tests/interview/` | MongoDB. `TEST_MONGO_URI`, or port 27099 on this machine |
| `npm run test:jobs` | `tests/jobs/run-tests.ts` | MongoDB |
| `npm run test:browser` | `tests/jobs/history-browser.mjs`, `history-refresh-browser.mjs`, `stage-race-browser.mjs` | A production build (`npm run build`), MongoDB and Chromium. Starts a fresh server for each suite on port 3111 (`CVA_BROWSER_PORT`). The suites register fixed usernames, so the database must be empty |
| No npm script yet | `tests/jobs/apply-tests.ts`, `outcomes-tests.ts`, `calendar-tests.ts`. Run each as in section 2 | MongoDB. Each uses its own `b_` database and drops it |
| `npm run test:documents` | `tests/documents/*-tests.ts` | MongoDB and a browser |
| `npm run test:ledger` | `tests/auto-apply/ledger-tests.ts` | MongoDB and a browser |
| `npm run test:agent` | `tests/auto-apply/agent-e2e.ts` | A browser |
| `npm run verify:career` | `lint`, `test:unit` and `test:auto-apply` | Nothing |

No suite in this table calls a model.

## 2. How the tests run

- There is no test framework. Each file is a script that runs with `node`, `tsconfig-paths` and `sucrase`, and exits with an error if a check fails.
- `sucrase` removes types without checking them. `tests/` is also outside `tsconfig.json`, so a type error in a test is not reported.
- To run one file: `node -r tsconfig-paths/register -r sucrase/register/ts tests/generate/prompt-tests.ts`.
- The network is replaced by fixed answers. Tests use invented people and employers.

| Suite | Covers |
|---|---|
| Career | Fit scoring, liveness, adverts, profile ordering and imports, model routing |
| Search | Filters, page reading for each board, merging and duplicates |
| AI | Key rotation, cooldowns, streams, time limits, provider order |
| Auto Apply | Application systems, questions, answers, stages, packs, submit guard, letter guards |
| Generate | Clarifications, claim check, prompts, cancellation, input limits, Resume Lab rendering |
| Security | Address checks, sign-in input, route protection, body limits, PDF text, approval rules, error handling |
| Jev | Client limits, masking, and what each decision may change |
| Jobs | Tracker, account, session, preference and profile routes, export and deletion |
| Documents | Content, cleaning of styles, printing, and runs that are cancelled, killed or picked up |
| Ledger | One submission per posting, crashes, races, waiting tabs and worker requests |
| Agent | Whole applications on forms served from this machine |

## 3. Suites that need a database or a browser

Use a disposable database. The tests write to it and delete from it.

```bash
docker run --rm -d -p 27017:27017 mongo:7
TEST_MONGO_URI=mongodb://127.0.0.1:27017/jobs_test npm run test:jobs
TEST_MONGO_URI=mongodb://127.0.0.1:27017/ledger_test npm run test:ledger
DOCUMENTS_TEST_MONGO_URI=mongodb://127.0.0.1:27017 npm run test:documents
```

Two Playwright versions are installed, and each needs its own browser:

| Suite | Install |
|---|---|
| `test:ledger`, `test:agent` | `npx playwright install chromium-headless-shell` |
| `test:documents` | `npx playwright-core install chromium-headless-shell` |

## 4. Continuous integration

`.github/workflows/ci.yml`, at the repository root, runs on pull requests and on pushes to `main`. It runs the type check, lint, every suite in section 1 except `test:agent`, a page printed with the packaged Chromium, a dependency audit, the production build and `test:browser`.

## 5. Live scripts

These open real sites or call real services. None of them submits an application.

| Command | What it does |
|---|---|
| `npm run agent:fill -- --pack pack.json` | Fills the form named in a pack. Options: `--resume <pdf>`, `--headless`, `--engine chromium\|firefox\|webkit`, `--screenshot <file>`. Save the `pack` value from `GET /api/auto-apply/job/[jobId]/pack` as the file |
| `npm run test:autofill-live` | Autofill on live forms in three browser engines. Needs `npx playwright install firefox webkit` |
| `npm run test:autofill-safari` | Autofill in Safari. Allow remote automation in Safari's developer settings first |
| `npm run test:jev:live` | One small Jev call |

`npm run agent` is not a test. It runs the application agent and **can send applications**. See [Application agent](features/application-agent.md).

Two scripts help with looking at documents. `tests/documents/render-all.ts <folder>` prints every starting design. `tests/documents/live.ts <folder>` uses real models and an invented person.

## 6. Letter evaluation

`npm run eval:letters` writes letters with real models for the invented person in `evals/fixtures/profile.json` and scores them with Promptfoo. It needs a model key in `.env`.

- `evals/promptfooconfig.yaml` holds the cases and checks: length, unsupported claims, layout defects and first person.
- `evals/provider.js` starts `evals/run-letter.ts` for each case.
- Model answers vary, so one failed case is a reason to look, not proof of a fault. Past results are in [Auto Apply quality metrics](auto-apply-quality-metrics.md).

## 7. What to run after a change

| Changed | Run |
|---|---|
| `src/lib/ai.ts`, `src/lib/ai-providers.ts` | `test:ai`, `test:unit` |
| `src/lib/search/` | `test:search`, `test:alerts` |
| `src/lib/cron/` | `test:cron` |
| `src/lib/auto-apply/` | `test:auto-apply`, `test:security`, `test:ledger`, `test:agent` |
| `src/lib/cover-letter*.ts`, `src/lib/generate/` | `test:auto-apply`, `test:generate`, `eval:letters` |
| `src/lib/career/` | `test:unit`, `test:jobs` |
| `src/lib/jobs/`, `src/lib/account/`, `src/lib/auth-session.ts` | `test:jobs`, `test:security` |
| `src/lib/documents/` | `test:documents` |
| `src/lib/resume/` | `test:generate`, `test:security` |
| `src/lib/jev/` | `test:jev` |
| `src/lib/models/` | `test:jobs`. It fails if a model is missing from `registry.ts` |
| `src/lib/net/`, `src/lib/http/`, `src/middleware.ts`, any route | `test:security` |
| Pages and components | `lint`, `npm run build`, and the checks in section 8 |

## 8. Manual checks

Start the app with `npm run dev`, create an account and use invented details.

| Page | Check |
|---|---|
| `/login` | Create an account, sign out, sign in. A wrong password shows a message |
| `/profile` | Save, reload, import a PDF. Save from two tabs: the second one says that the profile changed |
| `/documents` | Make a resume, ask for a change, cancel one, go back to a version, download |
| `/resume` | Pick items, make a PDF in each style, run the keyword check |
| `/generate` | Write a letter with and without Advanced Mode, export it |
| `/search` | Search two boards, stop, run a saved search |
| `/jobs` | Add a job by link and by text, move it, run the fit check, write interview notes |
| `/auto-apply` | Go from brief to apply in manual mode. Do not submit a real application |
| `/settings` | Change the password: another signed-in browser is asked to sign in. Export. Delete the account |

For every page: light and dark theme, a 375-pixel-wide window, keyboard only, and no errors in the browser console.

## 9. What is not covered

- Three job-tracker pages are driven in a browser by `test:browser`. The two search browser suites (`tests/search/search-stale-browser.mjs` and `search-eof-browser.mjs`) are not run: they fail, because search results can be cleared when the result and completion events arrive together.
- Only the job tracker, the application agent and the document printer have browser tests.
- Suites check fixed copies of job board pages. A board that changes its page is noticed only in use.
- Model quality is checked only by the letter evaluation, which does not run in CI.
