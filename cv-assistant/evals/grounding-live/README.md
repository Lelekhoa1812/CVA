# Live grounding eval: cover letter proof step

Measures how well the real cover letter proof step keeps supported sentences and drops unsupported ones, using a live model.

- `cases.json`: 44 synthetic, fictional, hand-labelled cases. Each has `id`, `class`, `source` (a profile sentence), `claim` (a letter sentence) and `expected` (`supported` or `unsupported`). Classes: faithful paraphrase, extra detail, actor reversal, polarity reversal, object/manner swap, unrelated lexical overlap, invented figure, courtesy or no-claim, disguised claim, and multilingual (French, Spanish, Vietnamese, Mandarin, both labels).
- `run.ts`: runs each case through `proveLetter` with `liveDeps` (the app's own path), then `settleLetter`.

## Outcome

A case is **kept** when its claim text survives `settleLetter` unchanged in the letter. Otherwise it is dropped, reworded or replaced.

- **falseKeep**: expected `unsupported`, kept.
- **falseDrop**: expected `supported`, not kept.
- **unstable**: the case had valid runs that disagreed.
- **errors / timeouts / unchecked**: runs that were not scored. A run is *unchecked* when no model answer was used and the code fallback decided instead. Those runs are excluded from the false counts.

## Run

From `cv-assistant/`:

```sh
node -r tsconfig-paths/register -r sucrase/register/ts evals/grounding-live/run.ts
```

- `EVAL_RUNS` (default 3): runs per case.
- `EVAL_TIMEOUT_MS` (default 60000): deadline for each model call.
- `EVAL_DRY=1`: fake model, no network, and `.env` is not read. It checks plumbing only. Its numbers mean nothing about accuracy.

The live run reads only variables starting with `NVIDIA_NIM_`, `MISTRAL_`, `OPEN_ROUTER_`, `MATILDA_`, `GEMINI_` or `FREEROUTER_` from `cv-assistant/.env`. A variable already set in the shell wins. It never reads or uses a database connection string. It prints provider names only and redacts loaded values from any error text. If no provider is configured, it stops before any call.

Concurrency is at most 3 cases in flight.

## Cost

Each case is one sentence, so one proof call per case run, plus at most one retry when a call fails. Full run at `EVAL_RUNS=3`: 44 × 3 = **132 model calls**, up to **264** with retries. Each call may fall back across providers inside the app's routing.

## Output

Prints a table per class and totals, variance across runs, and the unscored runs. Writes `results.json` (live) or `results-dry.json` (dry) next to the script. Those files hold outcomes and provider names only, no keys.

## Limits

- Single-sentence letters only. Multi-sentence interactions are not measured.
- The word-overlap guards in `letter.ts` apply only to English. Multilingual cases rely on the model alone.
- Labels are the author's judgement and have not been independently reviewed.
- Results are a small diagnostic sample. Do not treat them as performance estimates.
- Live runs have not been executed yet. Dry mode is the only verified mode.
