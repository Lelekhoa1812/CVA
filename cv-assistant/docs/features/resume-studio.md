# Resume Lab

`/resume` turns the saved profile into a PDF in one of five fixed layouts. For a design described in plain words, use [Documents](documents.md) instead.

## The page

1. **What to include.** Pick up to 20 jobs and projects. Skills can be edited for this resume only.
2. **Tailor to a job.** With this on, paste at least 20 words of the advertisement. The app scores every job and project, keeps the closest ones and rewords them. Your own picks and rewrites are not used while it is on.
3. **Look and wording.** Text size, colour, a switch that rewords everything, and a **Rewrite** control on each chosen item with a length and an optional focus. **Use my own words** goes back.
4. **Generate and preview.** Pick a layout, then generate. The layout, look, picks and advertisement are kept in this browser (`cv-assistant.resume.v1`). Rewrites are not.

After generating, the page says when items did not fit and were left out, or when the end was cut.

## Layouts

| Id | Name | Shape |
| --- | --- | --- |
| `style1` | Harvard | One column, centred name |
| `style2` | Chronological | Skills band, then profile and work history |
| `style3` | Modern | Grey side panel for contact, education, skills and languages |
| `style4` | Creative | Coloured banner and boxed items |
| `style5` | Ledger | Skills band over two columns |

All use the headings screening software expects: Summary or Profile, Experience, Projects, Education, Skills, Languages. The pictures in the picker are printed by the same code. Run `npm run samples:styles` after changing a layout.

## How a PDF is made

`src/app/api/generate-resume/route.ts` checks the request, runs tailoring when asked (`src/lib/resume/ai-coaching.ts`) and calls `renderResumePdf` in `src/lib/resume/pdf-renderer.ts`:

1. Reword with AI if asked.
2. When tailoring, ask Jev which items to lead with, shorten or drop (only with `JEV_SEND_PROFILE=true`).
3. Print at normal, compact and tight spacing until it fits two pages. Body text stays at 9.5 points or larger, and contact text at 7.5 points or larger. If none fits, drop the weakest item and try again. Skills stay on the page. The last job or project may leave so those lines still fit.
4. Enlarge the text, to at most 10 points, as far as it adds no page. "Large" may use a second page. "Small" skips this step and stays at 9.5 points.

Times is used when every character allows it. Otherwise Noto Sans is embedded. Chinese, Japanese, Korean and emoji are drawn from bundled Noto subsets, and only the subsets a document needs are embedded. Text with kana uses the Japanese font, other Han text the Chinese one. Documents also prints Hebrew, right to left. Arabic (every path), Hebrew (Resume Lab and cover letter) and scripts with no bundled font, such as Thai, are refused with a message that names them. Arabic draws correctly in Documents but cannot be read back from the PDF, so hiring software would get it wrong.

## What AI may change

- A rewrite with a figure the source does not contain is thrown away and the original kept (`src/lib/resume/grounding.ts`).
- So is one that says the person led or managed something when neither the text nor the job title does (`src/lib/text/authority.ts`).
- A tailored summary is used only if the profile has one. Tailored skills may only come from the person's list.

These are filters, not proof. A person should read the PDF before sending it.

## API

| Route | Use | Limit per minute |
| --- | --- | --- |
| `POST /api/generate-resume` | Returns the PDF. Headers `X-CV-Assistant-Resume-*` report pages, items used and whether the end was cut | 20 |
| `POST /api/resume/enhance-targeted` | Rewrites one item. `changed` is false when the original was kept | 60 |

## Known limits

- Two pages at most.
- These limits are counted in each server instance, so they are approximate in production.
- The keyword match under the preview compares words only. It does not predict what an employer's system will do.

## Tests

`npm run test:generate` prints invented people in every layout and checks that each word they wrote is on the page, nothing is added, text stays inside the page and its boxes, and the size rules hold.
