# Contributing guide

## Contents

1. [Repository layout](#1-repository-layout)
2. [Getting started](#2-getting-started)
3. [Conventions](#3-conventions)
4. [Adding an API route](#4-adding-an-api-route)
5. [Adding a page](#5-adding-a-page)
6. [Adding a model](#6-adding-a-model)
7. [Adding a Resume Lab style](#7-adding-a-resume-lab-style)
8. [Adding an application system to Auto Apply](#8-adding-an-application-system-to-auto-apply)
9. [Commits and pull requests](#9-commits-and-pull-requests)
10. [What not to commit](#10-what-not-to-commit)
11. [Documentation](#11-documentation)

## 1. Repository layout

| Path | Holds |
|---|---|
| `cv-assistant/src/` | The app. See the [module map](architecture.md#3-module-map) |
| `cv-assistant/tests/` | Test scripts |
| `cv-assistant/scripts/` | The application agent worker and live scripts |
| `cv-assistant/evals/` | Letter evaluation |
| `cv-assistant/docs/` | This documentation |
| `cv-assistant/public/` | Fonts, icons and pictures of the Resume Lab styles |
| `cv-assistant/PRODUCT.md`, `cv-assistant/DESIGN.md` | Product and design notes |
| `cv-assistant/graphify-out/` | Output of a code-graph tool. The app does not use it |
| `imgsrc/` | Pictures used in the README and docs |
| `.github/workflows/ci.yml` | Continuous integration |

## 2. Getting started

```bash
git clone https://github.com/Lelekhoa1812/CVA.git
cd CVA/cv-assistant
npm install
cp .env.example .env.local
npm run dev
```

Fill in `MONGO_URI`, `JWT_SECRET` and one model key first. See [Configuration](configuration.md). Run `npm run verify:career` to check the setup.

## 3. Conventions

- **TypeScript** is strict. Import with the `@/` alias, which points to `src/`.
- **Logic** goes in `src/lib/`. Keep pages and routes thin.
- **Comments** say why. Larger decisions start with "Motivation vs Logic": the reason first, then the approach.
- **Errors** shown to a person say what happened and what to do next, in plain words. Never return a stack trace or a provider's message.
- **Client requests** use the helpers in `src/lib/client.ts` or `buildApiUrl`, so that a base path works.
- **Model calls** go through `src/lib/ai.ts`. Pass the request's signal and a time limit, check the shape of the answer, and have a fallback. Put outside text in `dataBlock` from `src/lib/prompt-data.ts`.
- **Generated text** about a person must be checked against their profile before it is shown or saved.
- **Styling** uses Tailwind with the colour variables in `src/app/globals.css`. Check both themes.
- **Text** is in Australian English, with short sentences.

## 4. Adding an API route

1. Create `src/app/api/<segment>/route.ts` and wrap the handler in `withSession` from `src/lib/http/route.ts`.
2. If it calls a model or reads a page, add `modelRateLimit` and `maxDuration`.
3. Read the body with `readJsonBody` and a zod schema.
4. Put `userId` in every query. Return `notFound` for a record that is not the person's own.
5. If it opens a file by path, add it to `outputFileTracingIncludes` in `next.config.ts`.
6. Run `npm run test:security`. It finds every route by itself and fails if one answers without a session. A public route must be listed in `tests/security/route-auth-tests.ts`.
7. Add it to the [API reference](api-reference.md).

## 5. Adding a page

1. Create `src/app/<name>/page.tsx`, and a `layout.tsx` with the page title.
2. Add it to the navigation in `src/components/app/AppShell.tsx`.
3. The middleware protects it. The page still has to handle an ended session, an empty account and a failed request.

## 6. Adding a model

1. Create the schema in `src/lib/models/` with a required `userId`.
2. Register it as `mongoose.models.X || mongoose.model("X", schema)`, so that a reload does not register it twice.
3. Import it in `src/lib/models/registry.ts`. Export and account deletion then include it. `npm run test:jobs` fails if you forget.
4. Add it to [Data models](data-models.md).

## 7. Adding a Resume Lab style

1. Add the id to `ResumeTemplateId` and the drawing code in `src/lib/resume/pdf-renderer.ts`.
2. Add it to `selectedStyle` in `src/app/api/generate-resume/route.ts`.
3. Add its name to `src/components/resume/style-options.ts` and `scripts/style-samples.ts`, then run `npm run samples:styles` to print its picture into `public/styles`.
4. Add it to the styles in `tests/generate/resume-render-tests.ts` and run `npm run test:generate`.

Documents does not use these styles.

## 8. Adding an application system to Auto Apply

1. Recognise its addresses in `src/lib/auto-apply/ats.ts`.
2. Read its public job and form data in `src/lib/auto-apply/ats-clients.ts`. Use the shared fetch helper, which refuses private addresses.
3. Make sure `src/lib/auto-apply/submit-guard.ts` recognises its submit request.
4. Add a fixed copy of its answers to `tests/auto-apply/run-tests.ts`, and a form to `tests/auto-apply/agent-e2e.ts` if the agent should handle it.

## 9. Commits and pull requests

- Keep one change per commit. Say what it does in the subject.
- Stage only your own files.
- Run `npx tsc --noEmit`, `npm run lint` and the suites for what you changed. See [Testing](testing.md#7-what-to-run-after-a-change).
- For a change to a letter prompt or check, run `npm run eval:letters` and record the result in [Auto Apply quality metrics](auto-apply-quality-metrics.md).
- Open the pull request against `main`. Say what changed, what you ran, and what you did not run.

## 10. What not to commit

| Item | Why |
|---|---|
| `.env*` files other than `.env.example` | Keys, passwords and database addresses. Git ignores them |
| A real CV, letter, name, address or application form | The repository is public. Use invented people |
| Screenshots from the application agent or `agent:fill` | They show personal answers. `agent-fill.png` is not ignored by Git |
| `node_modules/`, `.next/`, `*.tsbuildinfo` | Generated |

## 11. Documentation

Change the documentation in the same pull request as the code. Name files and functions rather than line numbers, describe only what the code does, and use invented details in examples.
