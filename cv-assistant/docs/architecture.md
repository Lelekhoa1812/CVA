# Architecture

CV Assistant is one Next.js 15 application with a MongoDB database. The browser talks only to the app's own API. The server talks to MongoDB, the model providers and public job sites.

## Contents

1. [System view](#1-system-view)
2. [Pages](#2-pages)
3. [Module map](#3-module-map)
4. [How a request is handled](#4-how-a-request-is-handled)
5. [Sign-in and sessions](#5-sign-in-and-sessions)
6. [Long-running work](#6-long-running-work)
7. [Main flows](#7-main-flows)
8. [Fetching public pages](#8-fetching-public-pages)
9. [Browser storage](#9-browser-storage)
10. [Checks on generated text](#10-checks-on-generated-text)
11. [State kept in memory](#11-state-kept-in-memory)
12. [Known limits](#12-known-limits)

## 1. System view

```mermaid
flowchart LR
  B[Browser] --> A[Next.js app: pages and /api]
  A --> D[(MongoDB)]
  A --> M[NVIDIA NIM and fallback providers]
  A -. optional .-> J[Jev through FreeRouter]
  A --> W[Job boards and employer sites]
  A --> C[Chromium, prints documents]
  G[Application agent on the person's computer] --> D
  G --> E[Employer application forms]
```

| Part | Technology |
|---|---|
| Pages and API | Next.js 15 App Router, React 19, TypeScript, Tailwind CSS |
| Data | MongoDB with Mongoose |
| Models | OpenAI-compatible endpoints. See [AI layer](ai-layer.md) |
| PDFs | `pdf-lib` for Resume Lab and cover letters; Chromium for Documents, with `pdf-lib` as backup |
| Reading CVs | `pdfjs-dist`, `@napi-rs/canvas` for scanned pages, `mammoth` for DOCX |
| Job pages | `cheerio` |
| Application agent | Playwright, on the person's own computer |

## 2. Pages

| Path | Purpose |
|---|---|
| `/` | Home, with next steps and tracked jobs |
| `/login` | Sign in or create an account |
| `/profile` | Profile editor and CV import |
| `/documents`, `/documents/[id]` | Resumes and letters made by conversation |
| `/resume` | Resume Lab |
| `/generate` | Cover letters and employer answers |
| `/search`, `/search/new` | Job board search, and jobs from alerts |
| `/jobs`, `/jobs/[id]` | Tracked jobs and one job |
| `/jobs/offers`, `/jobs/save`, `/jobs/outcomes` | Offers, save a job from another site, and replies by resume and board |
| `/auto-apply` | Auto Apply |
| `/settings` | Preferences, saved answers, password, sessions, export and deletion |

`/control-room` redirects to `/jobs`. `src/components/app/AppShell.tsx` draws the navigation around every page except sign-in.

## 3. Module map

| Folder | Holds |
|---|---|
| `src/app/` | Pages, and route handlers under `src/app/api/` |
| `src/components/` | Interface, grouped by feature |
| `src/lib/ai.ts`, `src/lib/ai-providers.ts` | Model client and fallback providers |
| `src/lib/auth.ts`, `src/lib/auth-session.ts` | Tokens, cookies and the session check |
| `src/lib/http/`, `src/lib/rate-limit.ts` | Body reading, error answers, origin check and rate limits |
| `src/lib/account/` | Export and deletion |
| `src/lib/models/` | Mongoose models |
| `src/lib/career/` | Preferences, fit checks and reading of adverts |
| `src/lib/jobs/` | Tracker, job import, keyword report and interview questions |
| `src/lib/search/` | Search schema, filters and job board readers |
| `src/lib/auto-apply/` | Auto Apply engine and the application agent |
| `src/lib/documents/` | Documents: content, design, printing and checks |
| `src/lib/resume/` | Resume Lab: coaching, rewriting and PDF |
| `src/lib/generate/`, `src/lib/cover-letter*.ts` | Letters, questions and claim checks |
| `src/lib/jev/` | Optional decision model and its masking |
| `src/lib/net/` | Safe fetching of public pages |

`src/lib` does not import components. Two PDF writers use the layout and font helpers in `src/app/api/resume/`.

## 4. How a request is handled

1. `src/middleware.ts` refuses a state-changing API call from another site. For pages, it redirects to `/login` when there is no cookie. If the guard throws, pages go to `/login` and API calls return `401`.
2. The route checks the session with `getSession`, often through `withSession` in `src/lib/http/route.ts`.
3. Routes that cost model time check a rate limit.
4. `readJsonBody` in `src/lib/http/json.ts` reads the body up to a size limit, and a zod schema or the route's own checks validate it.
5. The work runs in `src/lib`, with the `userId` from the session in every query.
6. The route answers with JSON, or with a file.

Shared errors are listed in the [API reference](api-reference.md#15-errors).

## 5. Sign-in and sessions

- Passwords are hashed with bcrypt. Signing in sets a signed token in an `HttpOnly` cookie for 7 days.
- The token carries the account's session version. It is accepted only while the account exists and the version matches.
- A request that changes something always reads the version from the database. A read may use a version that this server instance saw in the last 5 seconds.
- Changing the password or signing out other devices raises the version, which ends every older session. The current browser gets a new cookie.
- Plain sign-out revokes that one sign-in (its token id is stored until the token would have expired) and clears this app's browser storage. Other devices stay signed in. Tokens issued before this change have no id and last until they expire.
- A forgotten password is reset by a link emailed to the profile email, else the work email. The link holds 32 random bytes, works once and for 30 minutes, and only its hash is stored. Using it signs out every device. The address is not verified, so a mistyped one sends the link to a stranger.
- A username that differs from a taken one only by case is refused. Sign-in takes the exact name first, then a single case-insensitive match.
- `src/components/AuthFetchGuard.tsx` watches API answers. A page that cannot load its data goes to sign-in and comes back afterwards. If the session ends later, a sign-in box opens over the page so that typed work is kept.

## 6. Long-running work

There is no queue. Work that outlasts a request uses one of these:

| Work | How it continues |
|---|---|
| Auto Apply run | Starts with `after()` and stores a heartbeat on the session. A read closes a run that has been silent for 150 seconds |
| Document turn | Each step is saved with a lease. Any later request for the document or the library picks up a turn whose worker stopped |
| Application agent | Runs in the local server, or in `npm run agent`, which takes requests from the database |
| Profile summaries | Written with `after()` once a save has been answered |
| Account deletion | Sweeps again with `after()` about 20, 90 and 280 seconds later |

Before a long job stores its result, it checks that the record it belongs to still exists. An Auto Apply letter that finishes after its application was deleted is not saved.

## 7. Main flows

### 7.1 Profile save

1. The page sends the whole profile with the revision it loaded.
2. The route refuses a save based on an old revision with `409`.
3. The write applies only if the account's `profileSaves` counter is unchanged since the read. Otherwise the route reads again and retries, up to 5 times.
4. Item summaries follow after the answer.

### 7.2 Search, tracking and fit

1. `/api/search/jobs/stream` reads the chosen boards and streams results.
2. Results are saved as `JobLead` records. Known ones are marked as seen before.
3. Tracking adds a `track` part to the same record. A job added by link joins the search result for the same posting.
4. A fit check reads the advert, scores it against the profile and preferences, and stores a `JobEvaluation`. It never replaces a pasted description.

### 7.3 Documents

A turn goes through brief, content, design, render, review and publish. See [Documents](features/documents.md).

### 7.4 Auto Apply

Brief, matches, review, apply. See [Auto Apply](features/auto-apply.md), its [engine](features/auto-apply-engine.md) and the [application agent](features/application-agent.md).

### 7.5 Letters

The studio at `/generate` and Auto Apply use different writers. See [Cover letter](features/cover-letter-generate.md) and [AI layer, section 10](ai-layer.md#10-prompts-and-guards).

## 8. Fetching public pages

Job pages are read on the server through `src/lib/net/public-url.ts`:

- only `http` and `https`, without credentials in the address;
- never a private, loopback or link-local address, or a local name. The name is resolved and checked, and so is every redirect;
- with a time limit and a size limit.

## 9. Browser storage

| Key | Holds |
|---|---|
| `theme` | Light or dark |
| Keys that start with `cv-assistant.` | Unfinished letters, Resume Lab choices, job descriptions and search results |
| `cv-assistant:profile-updated-at` | Tells other tabs that the profile was saved |

`src/lib/drafts.ts` remembers whose drafts a browser holds. They are removed when a different account signs in.

## 10. Checks on generated text

| Place | Check |
|---|---|
| Documents | Every statement is tied to a profile fact. Invented figures and names are refused. The finished page is read back |
| Resume Lab | A rewrite that adds a figure is dropped. Listed skills must be in the person's own text |
| Studio letters | A model looks for unsupported claims and the page shows a warning |
| Auto Apply letters | Rules look for invented employers, counts, professions, figures and skills. A model checks again. Failing sentences are removed or reported |
| Interview notes | A note with a figure that its CV entry does not contain is left blank |
| Job import | A title, company, location or salary that is not in the advert is dropped |
| Keyword report | Keywords must appear in the advert. Names that are also ordinary words, such as Go, R, C and Excel, count only when they are written as a skill |

These checks lower the risk of a false claim. They do not remove it.

## 11. State kept in memory

| State | Effect of several instances |
|---|---|
| Rate limits | Shared through MongoDB. If the database is unavailable or slow, each instance counts separately until it is back |
| Session versions (5 seconds, reads only) | Another instance may accept a read for up to 5 seconds after a session ends |
| Model keys, cooldowns, Jev budgets and caches | Each instance learns separately |
| Database connection | One per instance. A failed connection is forgotten, so the next request tries again |

## 12. Known limits

- There is no shared cache.
- Work that outlasts a function's time limit stops. Auto Apply then asks the person to continue, and a document turn is picked up by the next request.
- Search depends on how each board's public pages look. A board can block the server or change its page.
- The application agent cannot run on the hosted site.
- `/profile`, `/generate` and `/search` are large single-file pages.
