# Job search

`/search` looks for roles on six public job boards at once and shows them as they are found.

![Search form for six job boards](../../../imgsrc/search/overview.png)

## Contents

1. [Using it](#1-using-it)
2. [Where things are](#2-where-things-are)
3. [How a search runs](#3-how-a-search-runs)
4. [Boards](#4-boards)
5. [Filters](#5-filters)
6. [What is stored](#6-what-is-stored)
7. [Instructions and questions](#7-instructions-and-questions)
8. [Known limitations](#8-known-limitations)
9. [Tests](#9-tests)

## 1. Using it

1. Enter a job title and a location, and choose the boards.
2. Optionally add an instruction in your own words, or answer a few questions to narrow the search.
3. Press Search. Results appear one by one. A side list shows how each board is going. You can cancel and keep what was found.
4. For each result you can track it, tailor a resume, write a letter, open the advert or hide the card.

- "New" marks a job that no earlier search of yours has found. You can hide the ones you have seen.
- The same job on several boards is linked. You can archive the copies.
- **Recent searches** runs an earlier search again, or switches on alerts for it.
- The browser keeps the last results, so you can leave the page and come back. They are removed when another account signs in.

A tracked result appears in [My jobs](control-room.md).

## 2. Where things are

| Part | Code |
|---|---|
| Page | `src/app/search/page.tsx`, `src/components/search/` |
| Request rules | `src/lib/search/schema.ts`, `src/lib/search/types.ts` |
| Filters | `src/lib/search/filters.ts` |
| Order of work and events | `src/lib/search/server/stream.ts` |
| Reading each board | `src/lib/search/server/sources.ts` |
| Backup discovery | `src/lib/search/server/fallback.ts` |
| Instruction and questions | `src/lib/search/server/intent.ts` |
| Saving | `src/lib/career/search-persistence.ts` |
| Routes | [API reference, Search](../api-reference.md#38-search) |

## 3. How a search runs

`POST /api/search/jobs/stream` answers with one JSON object on each line.

1. The request is checked. An instruction, if there is one, is turned into extra hints.
2. A `SearchCampaign` is saved.
3. The boards are read one after another, in the order chosen.
4. Each result goes through the filters, and an exact repeat is dropped.
5. The result is saved and sent to the page.

If a board fails, it is tried again twice. After that the search goes on with the next board. A page that looks like a block is tried up to five more times, with short pauses. A search has at most 300 seconds.

## 4. Boards

| Board | How it is read |
|---|---|
| LinkedIn | Its public guest pages, 10 results at a time |
| SEEK, Indeed, CareerOne, Adzuna, Talent.com | The public results page, then each advert |

If one of the last five gives nothing, up to three addresses for that board are looked up through DuckDuckGo and read instead.

No board needs a sign-in, and none is used. CareerOne ignores the title in its address, so results that share no word with the title are dropped.

## 5. Filters

| Filter | Values |
|---|---|
| Posted | Any, 24 hours, 3, 7, 14 or 30 days |
| Workplace | Any, remote, hybrid, on site |
| Type | Any, full-time, part-time, contract, internship |
| Results for each board | 25, 50 (default) or 100 |

Filters are sent to a board when it supports them. They are then checked again on the title, company, location and short text of each result. A result that does not say what the filter asks for is left out. For example, "Remote" leaves out a remote job whose short text does not say so.

The tools above the results only narrow what is already shown.

## 6. What is stored

| Collection | Content |
|---|---|
| `SearchCampaign` | The request, the time, the total and the boards that were blocked |
| `JobLead` | One row for each job and account. Found again, it gets fresh details and keeps its tracking, notes and fit |
| `ApplicationEvent` | One event for each new job |

## 7. Instructions and questions

An instruction, such as "prefer small product teams", can change the title, place, boards, filters and keywords used. A summary is shown as "AI brief".

"Answer a few questions" asks up to five questions, one at a time. It uses your preferences and three recent roles.

A model has 25 seconds for each of these. If it does not answer, the search uses what you typed, and a built-in question is asked.

## Job alerts

Alerts are off until the person switches them on for a search under **Recent searches**. The scheduled sweep (`src/lib/cron/sweep.ts`) runs each of these searches at most once a day, up to three for each sweep, one after another. `src/lib/search/alerts.ts` holds the rules.

- A job is new when no earlier search of the same person found it. It is stored as a search result and is not tracked.
- The count shows on the search, in the menu and on Home. `/search/new` lists the jobs and clears the count.
- Each person can have alerts on 5 searches. No emails are sent.
- Alerts pause when the person has not opened the app for 30 days, and start again when they do.
- A job that an alert found counts as seen when the same search is run by hand.
- Boards that did not finish answering are named on the page. A run stopped by its time limit is finished on the next pass for those boards only; after three such stops in a row they wait for their normal day.
- A job is identified by its listing address, not its apply link, so two adverts that share an apply link stay separate. The same advert on two boards is grouped on the search page.

## 8. Known limitations

- Boards can block a server or change their pages. A blocked board is named in the results.
- Boards are read in turn, so later ones may be cut off in a long search. A page that does not answer in 12 seconds (`SEARCH_PAGE_TIMEOUT_MS`) is given up, and the board is named in the results. Choose fewer boards or fewer results.
- Strict filters leave out jobs whose short text does not mention the detail.
- Results are listed in the order they arrive. For a score, track the job and run the fit check.
- The address of the search is built for Australian versions of the boards.

## 9. Tests

`npm run test:search` uses fixed pages for each board. No live board is contacted.
