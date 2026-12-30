# Takeover: next steps for CV Assistant

_Written: 29 December 2026. Read [handoff.md](handoff.md) for decisions and rules._

**State:** no build work is approved and open. What remains needs the owner: a production release (the owner chose to leave production as is on 29 December) and choices about future work. No key rotation is needed. Do not start a held item on your own.

**Update, 29 December:** a further round closed most of step 5 (see T-081 to T-083). Still open: production (owner chose to leave it) and independent labelling of the eval cases (405 bodies, email format and long words were closed in T-084).

## Step 1: check the tree and CI (do this first)

```sh
cd /Users/liamle/Downloads/personal/cva
git fetch && git status -sb | rg -v graphify-out
git log --oneline -5
gh run list --limit 5
```

Expected: `main` level with `origin/main`, only `graphify-out` files dirty, latest CI run `success`. If CI failed, read `gh run view <id> --log-failed`, fix that first, and push.

## Step 2: local setup, only if you will change code

```sh
docker start cva-qa-mongo          # mongo:7 on 127.0.0.1:27099
cd cv-assistant
export TEST_MONGO_URI=mongodb://127.0.0.1:27099/cv_assistant_test
export MONGO_URI=mongodb://127.0.0.1:27099/cv_assistant
npx tsc --noEmit && npm run lint   # both must be clean: 0 errors, 0 warnings
```

Suites: `for s in generate documents security unit search ai jev auto-apply jobs cron alerts interview ledger; do npm run test:$s >/tmp/$s.log 2>&1; echo "$s=$?"; done` (about 8 minutes).

Before trusting a server already on port 3011, restart it with the variables above and no live model keys. How it was started is not confirmed. `next dev` also reads `.env`, so the exported `MONGO_URI` must be set in the same shell.

## Step 3: production (owner action, then yours)

1. Owner decision on 29 December: leave production as is. Do not run steps 1 to 4 unless the owner asks. If asked, ask the owner whether Vercel billing or the account is fixed (team `liam-4657`, project `cva`). Check with `curl -sI https://cva-pi.vercel.app | head -1`. On 29 December it returned `402` (`DEPLOYMENT_DISABLED`).
2. Ask for a fresh go-ahead to promote. The owner later closed the goal without production, so the earlier "promote" answer is no longer enough.
3. Follow `cv-assistant/docs/deployment.md`: staged build of the latest CI-green `main`, then promote. The Vercel CLI reported "Not authorized" on this machine, so the owner may need to run `vercel login`. Pushing does not deploy.
4. Signed-out checks: `/` and `/login` load; `/api/profile` returns 401 with `{"error":"Unauthorized","code":"unauthorized"}`.
5. Signed-in smoke test with the owner, on their own account: sign in, open Profile, make a resume in Resume Lab with coaching off, make a document, download both.
6. Note the result in `GOAL.md` and `cv-assistant/docs/mission-log.md` (next row T-081).

## Step 4: remind the owner

No key rotation is needed. The owner said so on 29 December. The FreeRouter key pasted into chat was not used or saved.

Owner decision on 29 December: leave the four pushed commits (`b2258d2`, `347d5cb`, `fd84f55`, `6eaf1e0`) with their `Co-authored-by` trailer. Do not rewrite `main`.

## Step 5: offer the next round (ask first)

Use the structured question tool. Candidates, none approved:

| Item | Where to start | Needs |
| --- | --- | --- |
| Letter repair picks some unrelated specificity cases | `repairContent` and `sourceReplacement` in `src/lib/documents/grounding.ts`; `tests/documents/specificity-tests.ts` | Owner go-ahead |
| Semantic proof gaps (model "no claim", actor/object/manner, multilingual) | `GOAL.md`, "Open grounding work" | Authorised live model calls |
| See the letter-cut note in the browser | Documents, make a letter, force an unsupported sentence | A model call or a stubbed reply |
| Stronger last-page fill (more text or larger type) | ADR 0007, `pdf-renderer.ts` | A new owner decision; "no new text" is current |
| Parser-text view | not built | Explicitly not approved |
| Per-source search retry | built | T-090, approved 30 December |
| Free HTML/CSS renderer | not built | Explicitly held |

## For any change you make

1. `graphify query "<question>"` before reading code.
2. Failing test first, then the fix.
3. Run the affected suites, `tsc`, lint; for UI, check 1440 and 390 px in light and dark.
4. `graphify update .`
5. `git add` named paths only (never `graphify-out`) and commit. Run `git log -1 --format=%B` and remove any `Co-authored-by` line **before** pushing, then push and check CI.

**Done when:** CI is green, `GOAL.md` / mission log match the code, and anything not verified is said plainly.

## 30 December assessment round (T-085)

Fixed: the items listed in mission-log row T-085. The owner chose not to take on: server-side fetch and apply-browser DNS pinning (read only finding, not reproduced), ignoring `CVA_ALLOW_PRIVATE_FETCH` in production, rule-based guards on studio letters and employer answers, and cancelling model work on disconnect. Skills and profile rewrites may embellish: the owner accepts that because nothing is saved until the person presses Save. Still open: production (402), independent labelling of eval cases.


## 30 December second round (T-086)

The owner picked every item from a second assessment; mission-log row T-086 lists them. Still open:

- Production is still 402. Before deploying, set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` and `APP_URL` on Vercel, and let the two new indexes (DocumentVersion, JobLead) build.
- Password reset has only been exercised against a local stand-in mail server. No real email has been sent.
- Reset links go to the unverified profile email (owner's choice).
- Arabic is refused on every path: Chromium draws it correctly but the PDF text cannot be read back. Hebrew prints in Documents only.
- Sign-ins issued before this change cannot be revoked by sign-out; they expire within 7 days.
- Two registrations differing only by case, sent at the same instant, could both succeed.
- Independent labelling of eval cases.

## 30 December third round (T-087)

The owner picked most items from a third assessment; mission-log row T-087 lists what changed.

The owner also asked for Auto Apply to get past CAPTCHAs, bot checks and login walls and to apply on LinkedIn, Seek and Indeed. That was refused and nothing was built. The existing route stays: the agent holds the tab, the person clears the check, and the agent carries on.

Behaviour to know about: in submit mode the agent may now send a written answer the person has not read, for a required question the approved draft missed. It passes the same profile check as other written answers, is recorded on the job, and is never used for declarations or sensitive questions.

Closed by T-088 below.

## 30 December clear-all round (T-088)

The owner asked for every open item to be cleared and chose: block private fetches, studio letter checks, a calendar note with a cancellation file, one test reset email (sent), and to keep refusing Arabic.

Still open:

- Production is 402 (Vercel billing). Before deploying, set `SMTP_*` and `APP_URL` on Vercel.
- The test reset email arrived in the owner's inbox (confirmed 30 December).
- The browser guard resolves a name just before the request, so a name that changes its answer in between is not fully closed. WebSocket and service-worker connections are not routed through it.
- Job-board search pages and the DuckDuckGo fallback use fixed hosts and are fetched without the guard.
- One step of calendar history is kept, so a date moved twice loses the first cancellation. Google and Outlook web links cannot be cancelled by a file.
- Written answers: drug, procedure and technique word lists are hand-written; outcome padding with no new fact can still pass.
- Outcome figures no longer count a job moved straight to Interview that was never marked Applied.
- Independent human labelling of eval cases.
