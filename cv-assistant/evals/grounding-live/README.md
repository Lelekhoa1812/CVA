# Live grounding eval: cover letter and resume-line proof steps

Measures how well the real proof steps keep supported text and drop unsupported text, using a live model. Three sets:

| Set | File | Path under test | Unit | "kept" means |
|---|---|---|---|---|
| `letter` (default) | `cases.json` | `proveLetter` + `settleLetter` | one letter sentence (44 cases) | the sentence survives unchanged in the letter |
| `lines` | `cases-lines.json` | `proveLines` | one rewritten resume line, bullet or summary (40 cases) | no problem is reported for the line |
| `paragraphs` | `cases-paragraphs.json` | `proveLetter` + `settleLetter` | each sentence of a 3 to 5 sentence paragraph (16 paragraphs, 80 sentences) | that sentence survives unchanged in the letter |

All cases are synthetic, fictional and hand-labelled. Labels are the author's judgement and have not been independently reviewed.

- `cases.json` entries: `id`, `class`, `source`, `claim`, `expected`.
- `cases-lines.json` entries: `id`, `class`, `block` (`bullet` or `summary`), `sources` (facts the line was rewritten from; two entries for joined claims), `line`, `expected`. Classes: faithful paraphrase, extra detail, actor reversal, polarity reversal, object or manner swap, invented figure, joined claim (two facts combined into a new claim, plus one supported control), and multilingual (fr, es, vi, zh, both labels).
- `cases-paragraphs.json` entries: `id`, `profile` (one or two jobs, each with `company`, `role`, `description`), `sentences` (each with `text`, `class`, `expected`). Sentence classes include faithful, invented detail or figure, honest gap, courtesy, polarity and actor reversal, object or manner swap, pronoun follow-on (`It involved...`), and two-job true or two-job move (work moved from one job to the other). A paragraph can hold a true sentence beside a false one. The runner checks that each paragraph splits into exactly its labelled sentences before any call.

## Outcome

- **falseKeep**: expected `unsupported`, kept.
- **falseDrop**: expected `supported`, not kept.
- **unstable**: the unit had valid runs that disagreed.
- **errors / timeouts / unchecked**: runs that were not scored. A run is *unchecked* when no model answer was used and the code fallback decided instead. Those runs are excluded from the false counts.

## Run

From `cv-assistant/`:

```sh
node -r tsconfig-paths/register -r sucrase/register/ts evals/grounding-live/run.ts
```

- `EVAL_SET=letter|lines|paragraphs|all` (default `letter`): which set to run. `all` runs the three together.
- `EVAL_RUNS` (default 3): runs per unit.
- `EVAL_TIMEOUT_MS` (default 60000): deadline for each model call.
- `EVAL_DRY=1`: fake model, no network, and `.env` is not read. It checks plumbing only. Its numbers mean nothing about accuracy. Known artifact: the fake marks every sentence as a claim, so greetings and courtesy lines are sometimes dropped. The letter set shows this too.

The live run reads only variables starting with `NVIDIA_NIM_`, `MISTRAL_`, `OPEN_ROUTER_`, `MATILDA_`, `GEMINI_` or `FREEROUTER_` from `cv-assistant/.env`. A variable already set in the shell wins. It never reads or uses a database connection string. It prints provider names only and redacts loaded values from any error text. If no provider is configured, it stops before any call.

Concurrency is at most 3 jobs in flight. A job is one case (letter, lines) or one paragraph (paragraphs).

## Cost

Calls per run, before retries (each call may fall back across providers inside the app's routing):

- `letter`: 44 cases, one proof call each → 44 per run.
- `lines`: 40 lines, each checked alone (one line per `proveLines` call, so the app's 12-line batching is not exercised) → 40 per run.
- `paragraphs`: 16 paragraphs of 3 to 5 sentences, one call each → 16 per run.

At `EVAL_RUNS=3`: letter 132, lines 120, paragraphs 48. A failed call may be retried once, so the worst case is about double. `EVAL_SET=all` is 300 calls at `EVAL_RUNS=3`, up to about 600 with retries.

## Output

Prints a table per class and totals, variance across runs, and the unscored runs. Class names are prefixed `line:` and `para:` for those sets. Writes one results file per set:

- letter: `results.json` (live) or `results-dry.json` (dry)
- lines: `results-lines.json` or `results-lines-dry.json`
- paragraphs: `results-paragraphs.json` or `results-paragraphs-dry.json`
- all: `results-all.json` or `results-all-dry.json`

Those files hold outcomes and provider names only, no keys. They are gitignored.

## Limits

- Lines are checked one at a time, so batching of up to 12 lines per call is not measured.
- Paragraphs are one block each. Multi-paragraph letters, the `fillLetter` and `dropRecital` steps, and resume bullets with more than one source are not measured.
- The word-overlap guards in `letter.ts` apply only to English. Multilingual cases rely on the model alone.
- Labels are the author's judgement and have not been independently reviewed.
- Results are a small diagnostic sample. Do not treat them as performance estimates.
- Live runs have been executed. The results recorded in `docs/mission-log.md` are:
  - Letter set, T-081 (before the proof fix): 44 cases, 3 runs, 0 false drops; 18 of 90 unsupported runs kept, all of them actor or polarity reversals.
  - Letter set, T-082 (after the proof fix): 0 of 90 unsupported runs kept; no true sentence dropped.
  - Lines set, T-083: 120 of 120 runs right across 40 resume lines.
  - Paragraphs set, T-083: no true sentence dropped across 80 sentences; one added word kept in 2 of 3 runs.
- These runs were made on 29 December 2026.
- Dry mode is the only mode that runs without a model. Its results are plumbing checks only.
