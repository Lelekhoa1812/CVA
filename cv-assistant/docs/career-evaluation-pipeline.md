# Fit check pipeline

`POST /api/jobs/[id]/fit` calls `assessFit` in `src/lib/jobs/fit.ts`. It answers "Is it a good fit?" on the page of a job.

## Steps

1. **Context.** `loadUserContextSnapshot` (`src/lib/career/context.ts`) reads the preferences from Settings and facts from the profile.
2. **History.** `loadOutcomeTelemetry` reads the last 40 checks.
3. **Advert.** `enrichLead` (`src/lib/career/market-analyst.ts`) reads the page and works out requirements, salary, work mode, employment type and whether the job still looks open. A stored description of 300 characters or more is kept. A shorter one is replaced only by a longer page.
4. **Score.** `scoreLeadFit` (`src/lib/career/career-strategist.ts`) asks the hard model tier for a score, matched requirements and gaps, and checks the shape of the answer.
5. **Guardrails.** The recommendation becomes `skip` if the job looks closed, if the person wants remote work and the role is not remote, or if the score is below the person's minimum.
6. **Save.** A `JobEvaluation` is added, and the job gets its latest score. The page shows the newest check.

If the model does not answer, a word comparison across seven dimensions gives the score.

## Fields

| Field | Values |
|---|---|
| `analysisSource` | `llm`; `fallback` when the model failed; `heuristic` when the word comparison is forced. A record without it counts as `heuristic` |
| `analysisVersion` | `2`. A record without it has version 0 |
| `gapMap[].code` | A stable id, such as `listing_freshness` or `work_mode_mismatch`. Old records may lack it |
| `jobUnderstanding` | What was read from the advert. Old records may lack it |

Old records are not changed. Run the check again to get the current fields.

Set `CONTROL_ROOM_STRATEGIST_MODE=heuristic` to use the word comparison without a model. `tests/career/run-tests.ts` does this.
