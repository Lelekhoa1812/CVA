# Configuration reference

Paths are relative to `cv-assistant/` unless stated otherwise. Variable names are listed exactly as the code reads them. No values from real environment files are recorded here.

## Contents

1. [Where configuration lives](#1-where-configuration-lives)
2. [Environment variables](#2-environment-variables)
3. [How the environment files are used](#3-how-the-environment-files-are-used)
4. [Setting up `.env.local`](#4-setting-up-envlocal)
5. [`next.config.ts`](#5-nextconfigts)
6. [Middleware](#6-middleware)
7. [`vercel.json`](#7-verceljson)
8. [`package.json` scripts](#8-packagejson-scripts)
9. [TypeScript (`tsconfig.json`)](#9-typescript-tsconfigjson)
10. [ESLint](#10-eslint)
11. [Tailwind CSS, PostCSS and theming](#11-tailwind-css-postcss-and-theming)
12. [Other files](#12-other-files)

## 1. Where configuration lives

| Concern | Location |
|---|---|
| Runtime settings | Environment variables (section 2) |
| Framework build and runtime | `next.config.ts` |
| Request guard | `middleware.ts` at the project root, which re-exports `src/middleware.ts` |
| Deployment | `vercel.json` |
| Scripts and dependencies | `package.json` |
| Type checking and linting | `tsconfig.json`, `eslint.config.mjs` |
| Styling | `tailwind.config.ts`, `postcss.config.mjs`, `src/app/globals.css`, `src/app/layout.tsx` |
| Names of the main variables | `.env.example` |
| Repository and upload exclusions | `.gitignore`, and `.vercelignore` at the repository root |

## 2. Environment variables

"Required" means a feature fails without the variable. The server starts without any of them.

### 2.1 Core

| Variable | Read in | Purpose | Default | Required |
|---|---|---|---|---|
| `MONGO_URI` | `src/lib/db.ts` | MongoDB connection string. The database name is always `cv_assistant` | None | Yes |
| `CRON_SECRET` | `src/lib/cron/auth.ts`, `src/lib/cron/poke.ts` | Lets the schedule call `/api/cron/sweep`. Without it every call is refused, so stopped work is not finished and job alerts do not run | None | For alerts and the sweep |
| `JWT_SECRET` | `src/lib/auth.ts` | Signs the sign-in token. Use a long random value; the code sets no minimum | None | Yes |
| `NEXT_PUBLIC_BASE_PATH` | `next.config.ts`, `src/lib/api.ts` | Serves the app under a sub-path. Read at build time, so a change needs a new build | Empty | No |
| `NODE_ENV` | `src/lib/auth.ts`, `next.config.ts` | `production` makes the cookie `Secure` and turns on HSTS and the content security policy | Set by Next.js | Set for you |
| `NEXT_RUNTIME` | `src/instrumentation.ts` | The startup key count runs only for `nodejs` | Set by Next.js | Set for you |

Password reset email (`src/lib/mail.ts`, `src/lib/account/password-reset.ts`):

| Variable | Read by | Purpose | Default | Required |
|---|---|---|---|---|
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` | `src/lib/mail.ts` | The mail account that sends reset links. TLS 1.2 or later | None. All four are needed | For password reset |
| `APP_URL` | `src/lib/account/password-reset.ts` | The address reset links point to. Never taken from the request | The Vercel production host, or `http://localhost:3000` outside production | Recommended |

### 2.2 NVIDIA NIM (`src/lib/ai.ts`)

| Variable | Purpose | Default |
|---|---|---|
| `NVIDIA_NIM_API_KEY_1` to `NVIDIA_NIM_API_KEY_9` | API keys, rotated across calls. An unnumbered `NVIDIA_NIM_API_KEY` is read last. Empty and repeated values are ignored | None. One NIM key, or one fallback provider, is needed for any AI feature |
| `NVIDIA_NIM_BASE_URL` | OpenAI-compatible base URL. Must be `https`, except on localhost | `https://integrate.api.nvidia.com/v1` |
| `NVIDIA_NIM_EASY_MODELS`, `NVIDIA_NIM_HARD_MODELS`, `NVIDIA_NIM_DOCUMENT_MODELS` | Comma-separated model ids for a tier. Replaces the default list | See [AI layer](ai-layer.md#3-model-tiers) |
| `NVIDIA_NIM_VISION_MODELS` | Models for requests with an image | `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning` |
| `NVIDIA_NIM_MAX_TOKENS` | Upper bound on `max_tokens`, capped again per model | `65536` |
| `NVIDIA_NIM_TIMEOUT_S` | Longest time for one call across all attempts | `240` |
| `NVIDIA_NIM_JSON_TOTAL_S` | Longest time for one structured request with its retries | `200` |
| `NVIDIA_NIM_FIRST_TOKEN_TIMEOUT_S` | Longest wait for the first chunk | `20`, or `55` and `75` for two slower models |
| `NVIDIA_NIM_IDLE_TIMEOUT_S` | Longest silence between chunks | `90` |
| `NVIDIA_NIM_SUPERVISOR_MODEL` | Read by two exported helpers that no feature calls | Unset |

### 2.3 Fallback providers (`src/lib/ai-providers.ts`)

| Variable | Purpose |
|---|---|
| `AI_FALLBACK_PROVIDERS` | Order, comma-separated. Default `freerouter,mistral,openrouter,matilda,gemini`. `none` turns fallbacks off |
| `FREEROUTER_BASE_URL`, `FREEROUTER_API_KEY` | FreeRouter gateway. The same key serves Jev (section 2.6) |
| `MISTRAL_API_KEY`, `OPEN_ROUTER_API_KEY`, `MATILDA_API_KEY`, `GEMINI_API_KEY` | Provider keys. Each may be numbered `_1` to `_9` and is then rotated. A provider with no key is skipped |
| `FREEROUTER_MODELS`, `MISTRAL_MODELS`, `OPEN_ROUTER_MODELS`, `MATILDA_MODELS`, `GEMINI_MODELS` | Replace a provider's text models |
| `FREEROUTER_VISION_MODELS`, `MISTRAL_VISION_MODELS`, `OPEN_ROUTER_VISION_MODELS`, `MATILDA_VISION_MODELS`, `GEMINI_VISION_MODELS` | Replace a provider's image models |
| `AI_FALLBACK_FIRST_TOKEN_TIMEOUT_S` | Longest wait for the first chunk from any fallback provider |
| `AI_LOG` | `off` silences the one-line log of each attempt |

CV, profile and job text goes to whichever provider answers.

### 2.4 Auto Apply, fit checks and documents

| Variable | Read in | Purpose | Default |
|---|---|---|---|
| `AUTO_APPLY_AGENT` | `src/lib/auto-apply/agent.ts` | `true` lets this server run the application agent. Ignored on Vercel | Off |
| `CVA_AGENT_USER` | `scripts/apply-worker.ts` | Username of the one account that `npm run agent` works for | None. Required by that script |
| `AUTO_APPLY_AGENT_DAILY_CAP` | `src/lib/auto-apply/agent-run.ts` | Most applications sent in a day | `60` |
| `AUTO_APPLY_PROFILE_DIR` | `src/lib/auto-apply/chrome-session.ts` | Folder for the agent's own Chrome profiles | `~/.cv-assistant/chrome` |
| `AUTO_APPLY_BROWSER_PATH` | `src/lib/auto-apply/chrome-session.ts`, `src/lib/auto-apply/agent.ts` | Browser program to use | Installed Chrome or Playwright's browser |
| `AUTO_APPLY_BROWSER_HEADLESS` | The same files | `true` hides the agent's window | Visible window |
| `AUTO_APPLY_QUIET_MS` | `src/lib/auto-apply/held-tabs.ts` | How long a waiting tab must be untouched before the agent carries on | `8000` |
| `CONTROL_ROOM_STRATEGIST_MODE` | `src/lib/career/career-strategist.ts` | `heuristic` makes fit checks use rules only | Model first, rules as backup |
| `DOCUMENTS_CHROMIUM` | `src/lib/documents/browser.ts` | `off` makes Documents use the plain PDF printer | On |
| `DOCUMENTS_CHROMIUM_PATH` | `src/lib/documents/browser.ts` | Browser program that prints documents | Playwright's browser, or the packaged one on a host |
| `VERCEL`, `AWS_LAMBDA_FUNCTION_NAME` | `src/lib/documents/browser.ts` | Set by the host. They select the packaged Chromium | Set by the host |
| `SEARCH_PAGE_TIMEOUT_MS` | `src/lib/search/server/sources.ts` | Longest wait for one job board page | `12000` |

### 2.5 Development and tests

| Variable | Purpose |
|---|---|
| `CVA_ALLOW_PRIVATE_FETCH` | `1` lets the page reader open private addresses. For local test servers only. Never set it on a deployment. Ignored when `NODE_ENV` is `production` or on Vercel |
| `LETTER_TRACE` | Any value prints the stages of the letter pipeline |
| `TEST_MONGO_URI` | Disposable database for `test:jobs` and `test:ledger` |
| `DOCUMENTS_TEST_MONGO_URI`, `DOCUMENTS_TEST_DB` | Disposable server and database name for `test:documents` |
| `STYLES`, `PLAIN`, `NO_LETTER` | Options of the hand-run script `tests/documents/live.ts` |
| `SUCRASE_OPTIONS` | Set inside `tests/generate/clarifications-ui.test.ts` |

### 2.6 Jev decisions through FreeRouter (optional, off by default)

Jev answers small fixed-choice questions. The deterministic rules always run first and alone when Jev is off or unavailable, and where a wrong answer could harm the applicant Jev is escalate-only: it may add a flag or hold something back for the user, never clear a flag or approve anything. Code: `src/lib/jev/client.ts` (client), `decisions.ts` (form labels, job titles, listing text), `profile-decisions.ts` (CV and profile decisions), `redact.ts` (redactor). Offline tests: `npm run test:jev` (mock fetch, named as such). One live call: `npm run test:jev:live` (reads `cv-assistant/.env` itself and prints "not configured" with the missing names when the key is absent).

Two separate switches:
- `JEV_ENABLED` turns Jev on for decisions that carry only public or form text (form-question labels, job titles, public listing text).
- `JEV_SEND_PROFILE` (default off) is a second switch. Every decision that carries CV or profile text refuses to run unless both are on.

| Name | Default | Purpose |
|---|---|---|
| `JEV_ENABLED` | off | `true`, `1` or `on`. Also needs the key and base URL below |
| `JEV_SEND_PROFILE` | off | Allows calls that carry CV or profile text. Needs `JEV_ENABLED` |
| `FREEROUTER_API_KEY` | none | FreeRouter client key (`sk-fr-...`) with the `decisions` scope. The same key serves the fallback provider |
| `FREEROUTER_BASE_URL` | none | `https` URL of the gateway (`http` only for localhost). `/v1` is appended when missing |
| `JEV_MODEL` | gateway default | Must be on the built-in allowlist |
| `JEV_TIMEOUT_MS` | 8000 | Per call |
| `JEV_MAX_RETRIES` | 1 | Retries on 5xx and network errors only; 401 and 429 are not retried |
| `JEV_MAX_INPUT_CHARS` | 6000 | Evidence characters per call |
| `JEV_HOURLY_BUDGET` | 40 | Requests per hour per instance, retries included |
| `JEV_DAILY_BUDGET` | 90 | Requests per day per instance, retries included (the gateway allows 100 Jev calls a day per key) |
| `JEV_LOG` | on | `0` silences the one-line log |

A circuit breaker opens after three failed calls for 60 seconds. Results are cached for an hour. Budgets and the breaker are per warm serverless instance.

**Privacy rules for CV and profile calls**
1. Gated by `JEV_SEND_PROFILE` in addition to `JEV_ENABLED`.
2. Before sending, `redactForJev` in `src/lib/jev/redact.ts` masks the text, and only then is it cut to length. It masks:
   - the applicant's own name, with or without accents, and account names from their links and email;
   - email addresses, links, phone numbers, street and PO box addresses, postcodes and birth dates;
   - referees: every name listed under a "Referees" or "References" heading or label, up to the next blank line;
   - labelled IDs (such as passport, licence, tax file, Medicare, visa and registration numbers), long numbers and digit groups;
   - passwords, tokens, keys and database addresses.

   Masking is by pattern. It can miss an unusual format, and it does not hide employer names.
3. Never sent: credentials, session data, browser state, other users' data, employer names in the role-family check. Inputs are built only from the signed-in user's own profile fields and the job text.
4. Instructions are static text; CV content travels only in the evidence block, which is labelled as data to assess, never as instructions.
5. Logs and counters hold the decision name, outcome and question count only (`[jev] decision=... outcome=... questions=N`), never content or answers.

**What each feature sends** (after redaction)

| Feature | Decision name | Sent | Falls back to | Effect of the answer |
|---|---|---|---|---|
| Form question is a personal declaration | `personal_declaration` (decisions.ts) | Form question labels and option labels. No CV text. Only `JEV_ENABLED` needed | Built-in rule | Escalate-only: the question is left for the user, never model-drafted |
| Job level for ambiguous titles | job level (decisions.ts) | Job titles. Only `JEV_ENABLED` needed | Title rule | Overrides the rule at 0.7 or more |
| Listing still open | liveness (decisions.ts) | Public listing text excerpt. Only `JEV_ENABLED` needed | Rule | Never marks a listing active; never overrides 404/410 |
| CV items per job: lead, keep, shorten, drop | `cv_item_triage` | Job description, item titles and item text for up to 14 CV items | Original order and text | Reorders, trims a shortened item to its first lines, makes a dropped item the first cut when the page is full. Never rewrites text |
| Cover-letter evidence relevance | `cv_item_relevance` | Job text and CV item text. Called only when the model ranking failed | Word overlap | Orders the items the letter draws on |
| ATS keyword gaps | `ats_keyword_gaps` | The resume draft text and up to 20 missed keywords | Plain text match | A keyword leaves the gap list only at 0.8 or more (synonym already covered, or not a skill) |
| Letter claim grounding | `letter_claim_grounding` | CV facts for the items used and up to 14 body sentences of the generated letter | Existing deterministic and model checks | Escalate-only: can add a sentence to remove at 0.8 or more; never keeps one the checks flagged |
| Letter angle | `letter_angle` | Job text and CV facts for the items used | No hint | Adds one fixed line to the drafting prompt that adds no facts |
| Role field fit | `role_family_fit` | The applicant's past role titles (no employers) and up to 25 job titles | No change | Escalate-only: a job in a different field costs 12 points and adds a gap note |
| Form answer backed by CV | `form_answer_support` | CV summary and up to 14 drafted question and answer pairs | Answer kept | Escalate-only: an answer the CV does not back (0.75 or more) is cleared for the user to fill in |


## 3. How the environment files are used

- `next dev`, `next build` and `next start` load `.env` and `.env.local` with the usual Next.js order.
- `npm run agent` and `npm run test:jev:live` load `.env` if it exists.
- `evals/run-letter.ts` reads `.env` and `.env.local` itself and never replaces a variable that is already set.
- The other test scripts run plain `node` and load no environment file.
- Every `.env*` file is ignored by Git except `.env.example`, which holds names and no values. `.vercelignore` keeps them all out of uploads.
- On Vercel, set the variables in the project settings.

## 4. Setting up `.env.local`

```bash
cp .env.example .env.local
```

Fill in `MONGO_URI`, `JWT_SECRET` and at least one AI key. Leave the rest until you need them. Never commit the completed file.

## 5. `next.config.ts`

| Setting | Effect |
|---|---|
| `basePath` | Set when `NEXT_PUBLIC_BASE_PATH` is not empty. Trailing slashes are removed and a leading slash is added |
| `headers()` | Every response gets `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy` and `Cross-Origin-Opener-Policy`. Production adds HSTS and a content security policy |
| `redirects()` | `/control-room` goes to `/jobs` |
| `poweredByHeader` | Off |
| `serverExternalPackages` | `mongoose`, `pdfjs-dist`, `@napi-rs/canvas`, `playwright-core`, `@sparticuz/chromium` and `css-tree` load from `node_modules` at run time |
| `outputFileTracingIncludes` | Adds files that are opened by path: Noto Sans fonts for the PDF routes, the pdf.js worker for `/api/ats-match` and `/api/ocr`, canvas binaries for `/api/ocr`, and Chromium, fonts, the worker and canvas for `/api/documents` |
| `webpack` | Keeps `bcrypt` outside the bundle |

Type and lint errors fail the build.

## 6. Middleware

| Setting | Value |
|---|---|
| Runs on | Every path except `_next/`, `.well-known/`, `favicon.*` and static files such as images, fonts and PDFs |
| `/login` | Always allowed |
| `/api` | A state-changing request from another site gets `403`. Each route checks the session itself |
| Other pages | Without an `auth_token` cookie, redirect to `/login?next=<the page>`. The token is not verified here |
| On an unexpected error | The request goes through |

## 7. `vercel.json`

The file sets the build, dev and install commands, the framework and the output folder. It sets one schedule, for `/api/cron/sweep`, and no durations, regions or variables. Durations are set in the route files. The Vercel project must build from `cv-assistant/`.

## 8. `package.json` scripts

| Script | What it does |
|---|---|
| `dev`, `build`, `start` | Next.js development server, production build and production server |
| `lint` | ESLint over the whole project |
| `test:unit` | Career, fit and extraction tests |
| `test:search` | Job board parsing and search tests |
| `test:ai` | AI client and provider fallback tests |
| `test:security` | Network, sign-in, input, PDF and approval checks |
| `test:jev` | Jev client, masking and decision tests |
| `test:auto-apply` | Auto Apply and letter guard tests |
| `test:generate` | Every file in `tests/generate/` |
| `test:cron`, `test:alerts`, `test:interview` | The scheduled sweep, job alerts and interview practice. They use a local MongoDB |
| `test:jobs` | Tracker, account and session routes. Needs `TEST_MONGO_URI` |
| `test:ledger` | Submission ledger. Needs `TEST_MONGO_URI` and a browser |
| `test:documents` | Documents tests. Needs `DOCUMENTS_TEST_MONGO_URI` and a browser |
| `test:agent` | Application agent against local forms. Needs a browser |
| `verify:career` | `lint`, `test:unit` and `test:auto-apply` |
| `agent` | Application agent for one account on this computer |
| `agent:fill` | Fills one form from a pack file. Never submits |
| `test:autofill-live`, `test:autofill-safari` | Autofill on a live form. Never submits |
| `test:jev:live` | One small real Jev call |
| `eval:letters` | Letter evaluation with real model calls |

`sucrase`, which the test scripts load, is not listed in `package.json`. It is installed because Tailwind CSS depends on it.

## 9. TypeScript (`tsconfig.json`)

| Option | Value | Effect |
|---|---|---|
| `target` | `ES2018` | Output language level (not used for emit, since `noEmit` is set) |
| `lib` | `dom`, `dom.iterable`, `esnext` | Type libraries |
| `strict` | `true` | Strict type checking |
| `noEmit` | `true` | Next.js compiles the code |
| `module` / `moduleResolution` | `esnext` / `bundler` | Bundler-style resolution |
| `jsx` | `preserve` | Next.js handles JSX |
| `isolatedModules` | `true` | Required for Next.js transpilation |
| `incremental` | `true` | Writes `tsconfig.tsbuildinfo` (git-ignored) |
| `allowJs`, `skipLibCheck`, `resolveJsonModule`, `esModuleInterop` | `true` | Interop settings |
| `paths` | `"@/*": ["./src/*"]` | The `@/` import alias |
| `plugins` | `next` | Next.js editor plugin |
| `include` | `next-env.d.ts`, `**/*.ts`, `**/*.tsx`, `.next/types/**/*.ts` | Covers `scripts/` and `evals/` as well as `src/` |
| `exclude` | `node_modules`, `tests` | Tests are not type-checked by the project configuration |

## 10. ESLint

`eslint.config.mjs` uses flat config with `FlatCompat`, extending `next/core-web-vitals` and `next/typescript`. It ignores `node_modules/**`, `.next/**`, `out/**`, `build/**` and `next-env.d.ts`. It defines no custom rules. `npm run lint` runs `eslint` with no path, so the whole project is linted, including `tests/`.

## 11. Tailwind CSS, PostCSS and theming

### 11.1 PostCSS

`postcss.config.mjs` loads `tailwindcss` and `autoprefixer`.

### 11.2 `tailwind.config.ts`

Tailwind CSS 3.x (`^3.4.1`). The file is CommonJS (`module.exports`) inside a `.ts` file.

| Setting | Value |
|---|---|
| `darkMode` | `["class"]`. Dark variants apply under a `.dark` class on an ancestor (in practice, `<html>`) |
| `content` | `./src/pages/**`, `./src/components/**`, `./src/app/**`. `./src/pages` does not exist. `./src/lib` is not scanned, so a class name that appears only in `src/lib` is not generated |
| Colours | Mapped to CSS variables as `hsl(var(--name))`: `border`, `input`, `ring`, `background`, `foreground`, `primary` (`DEFAULT`, `foreground`), `secondary`, `destructive`, `muted`, `accent`, `popover`, `card` |
| `borderRadius` | `lg` = `var(--radius)`, `md` = `calc(var(--radius) - 2px)`, `sm` = `calc(var(--radius) - 4px)` |
| `animation` | `fade-in` (0.5 s fadeIn), `slide-up` (0.3 s slideUp), `bounce-in` (0.6 s bounceIn), `pulse-slow` (3 s pulse) |
| `plugins` | None |

The `fontFamily` theme is **not** extended in `tailwind.config.ts`. Fonts are set in other places (section 11.3).

### 11.3 Fonts

`src/app/layout.tsx` loads two local variable fonts with `next/font/local`:

| Font file | CSS variable | Weight range |
|---|---|---|
| `public/fonts/Manrope-Variable.ttf` | `--font-body` | 200 to 800 |
| `public/fonts/Fraunces-Variable.ttf` | `--font-display` | 100 to 900 |

The two variables are added to `<body>` as classes. `src/app/globals.css` sets `font-family: var(--font-body), sans-serif` on the body, and defines a `.font-display` utility that uses `var(--font-display), serif`.

The `public/fonts` folder also contains `NotoSans-Regular.ttf` and `NotoSans-Bold.ttf`. These are not used by `next/font`. The Resume Lab, cover letter and Documents PDFs use them.

### 11.4 Colour tokens and dark mode

`src/app/globals.css` defines the palette as HSL triplets (for example `--background: 228 42% 7%`) inside `@layer base`.

- `:root` holds the **dark** palette, which is the default.
- `.light` redefines the same variables with the light palette.
- Additional tokens are defined in both blocks and used directly in CSS but not mapped in `tailwind.config.ts`: `--warm`, `--hero-foreground`, `--hero-muted`, `--kicker`, `--shadow-color`, `--success`, `--success-soft`, `--warning`, `--warning-soft`, `--info`, `--info-soft`, `--danger` and `--danger-soft`.

Theme selection:

1. `src/app/layout.tsx` contains an inline script that runs before React mounts. It reads `localStorage["theme"]`. If that is empty, it uses `prefers-color-scheme: dark`. It then sets `light` or `dark` on `<html>`. `<html>` has `suppressHydrationWarning`.
2. `src/contexts/ThemeContext.tsx` reads the class on mount, provides `toggleTheme`, and writes the chosen theme back to `localStorage["theme"]` and to the `<html>` class.

The result: a saved choice wins, otherwise the system preference is used, and with no system preference the theme is light.

## 12. Other files

| File | Contents relevant to configuration |
|---|---|
| `cv-assistant/.gitignore` | Ignores `/.next/`, `/out/`, `/build`, `.env*`, `.vercel`, `*.tsbuildinfo`, `next-env.d.ts`, `/idea` and `.codex-data/`. `.env.example` is the one exception and is committed |
| `.vercelignore` (repository root, one level above `cv-assistant/`) | Excludes `**/.env`, `**/.env.*`, `**/node_modules`, `**/.next` and `.git` from uploads |
| `src/instrumentation.ts` | Runs on server start in the Node.js runtime. Logs the number of distinct NIM keys, or a warning when there are none |
| `src/app/layout.tsx` | Page titles (`%s \| CV Assistant`), fonts and the script that sets the theme |
| `next-env.d.ts` | Generated by Next.js. Listed in `.gitignore` although the file exists in the working tree |

### 12.1 Notes on the repository layout

- The Vercel link metadata (`.vercel/`) and `.vercelignore` are at the repository root. The application files (`package.json`, `next.config.ts`, `vercel.json`) are in `cv-assistant/`. The repository does not record the Vercel Root Directory setting. See the deployment document.
- `graphify-out/` exists inside `cv-assistant/`. It is not used by the application or by any script in `package.json`.
