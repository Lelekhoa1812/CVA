# Takeover: next steps for CV Assistant

_Written: 29 December 2026. Read [handoff.md](handoff.md) for decisions and rules._

**State:** no build work is approved and open. What remains needs the owner: a production release, a key rotation, and choices about future work. Do not start a held item on your own.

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

1. Ask the owner whether Vercel billing or the account is fixed (team `liam-4657`, project `cva`). Check with `curl -sI https://cva-pi.vercel.app | head -1`. On 29 December it returned `402` (`DEPLOYMENT_DISABLED`).
2. Ask for a fresh go-ahead to promote. The owner later closed the goal without production, so the earlier "promote" answer is no longer enough.
3. Follow `cv-assistant/docs/deployment.md`: staged build of the latest CI-green `main`, then promote. The Vercel CLI reported "Not authorized" on this machine, so the owner may need to run `vercel login`. Pushing does not deploy.
4. Signed-out checks: `/` and `/login` load; `/api/profile` returns 401 with `{"error":"Unauthorized","code":"unauthorized"}`.
5. Signed-in smoke test with the owner, on their own account: sign in, open Profile, make a resume in Resume Lab with coaching off, make a document, download both.
6. Note the result in `GOAL.md` and `cv-assistant/docs/mission-log.md` (next row T-081).

## Step 4: remind the owner

Rotate the FreeRouter key that was pasted into chat, if not already done.

Also ask, if still open: four pushed commits (`b2258d2`, `347d5cb`, `fd84f55`, `6eaf1e0`) carry a `Co-authored-by` trailer. Removing it rewrites `main` and needs a force push; leaving it is the safe default.

## Step 5: offer the next round (ask first)

Use the structured question tool. Candidates, none approved:

| Item | Where to start | Needs |
| --- | --- | --- |
| Letter repair picks some unrelated specificity cases | `repairContent` and `sourceReplacement` in `src/lib/documents/grounding.ts`; `tests/documents/specificity-tests.ts` | Owner go-ahead |
| Semantic proof gaps (model "no claim", actor/object/manner, multilingual) | `GOAL.md`, "Open grounding work" | Authorised live model calls |
| See the letter-cut note in the browser | Documents, make a letter, force an unsupported sentence | A model call or a stubbed reply |
| Stronger last-page fill (more text or larger type) | ADR 0007, `pdf-renderer.ts` | A new owner decision; "no new text" is current |
| Parser-text view; per-source search retry | not built | Explicitly not approved |
| Free HTML/CSS renderer | not built | Explicitly held |

## For any change you make

1. `graphify query "<question>"` before reading code.
2. Failing test first, then the fix.
3. Run the affected suites, `tsc`, lint; for UI, check 1440 and 390 px in light and dark.
4. `graphify update .`
5. `git add` named paths only (never `graphify-out`) and commit. Run `git log -1 --format=%B` and remove any `Co-authored-by` line **before** pushing, then push and check CI.

**Done when:** CI is green, `GOAL.md` / mission log match the code, and anything not verified is said plainly.
