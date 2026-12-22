# CV Assistant

CV Assistant is an AI-assisted career workspace. It keeps one source of truth for your profile, then uses it to build tailored resumes, cover letters, job searches and assisted applications. The app is built with Next.js 15, React 19, TypeScript, Tailwind CSS, MongoDB and NVIDIA NIM.

**Live demo:** [cva-pi.vercel.app](https://cva-pi.vercel.app/)

## What it does

| Module | Route | Purpose |
|---|---|---|
| Profile | `/profile` | Store your contact details, professional summary, skills, experiences and projects. Import from pasted text, DOCX or PDF, including scanned pages. |
| Documents | `/documents` | Ask for a resume or cover letter in your own words, with the style and layout you want. Each page is checked before you see it, and every version is kept. |
| Resume Lab | `/resume` | Pick what to include, match it to a job, check its keywords and download a PDF in one of five templates. |
| Cover letter | `/generate` | Write a letter from a job description and your own experience, with a check of each claim. |
| Find jobs | `/search` | Search six job boards at once, run an earlier search again and see only what is new. |
| My jobs | `/jobs` | Follow each job from saved to offer. Add one by link, see how you fit, prepare for the interview. |
| Auto Apply | `/auto-apply` | Find roles, prepare each application, and have an agent on your own computer fill in the forms. **You choose whether it sends them or you do.** |
| Settings | `/settings` | Preferences, password, sessions, data export and account deletion. |

Every module reads from the same profile, so a fact you add once is available everywhere, and generated text is checked against that profile. Read every draft before you send it.

## Screens

These pictures use an invented person and invented employers.

| Home | Home, dark theme |
|---|---|
| ![Home with next steps and tracked jobs](./imgsrc/home/home-light.png) | ![Home in the dark theme](./imgsrc/home/home-dark.png) |

**Documents.** Say what you want; it writes, prints and checks the page.

![A resume made from the request "Dark green accent, two columns"](./imgsrc/documents/workspace.png)

**Auto Apply.** Brief, matches, review, apply.

![Review step with the letter and approval](./imgsrc/auto-apply/review-job.png)

| My jobs | One job |
|---|---|
| ![Tracked jobs by stage](./imgsrc/jobs/board.png) | ![Fit, keyword match, interview preparation and progress](./imgsrc/jobs/detail.png) |

| Find jobs | Resume Lab |
|---|---|
| ![Search form for six job boards](./imgsrc/search/overview.png) | ![Choosing what a resume includes](./imgsrc/resume/overview.png) |

| Cover letter | Profile |
|---|---|
| ![Cover letter brief](./imgsrc/generate/overview.png) | ![Profile details](./imgsrc/profile/overview.png) |

| Phone | Phone menu |
|---|---|
| <img src="./imgsrc/home/home-mobile.png" alt="Home on a phone" width="260"> | <img src="./imgsrc/home/mobile-menu.png" alt="Menu on a phone" width="260"> |

## Quick start

Requirements: Node.js 22 (recommended), npm, a MongoDB database and an API key for NVIDIA NIM or one of the [other supported model providers](./cv-assistant/docs/configuration.md#23-fallback-providers-srclibai-providersts).

```bash
git clone https://github.com/Lelekhoa1812/CVA.git
cd CVA/cv-assistant
npm install
```

Copy `cv-assistant/.env.example` to `cv-assistant/.env.local` and fill in at least:

```env
MONGO_URI=your_mongodb_connection_string
JWT_SECRET=your_jwt_secret
NVIDIA_NIM_API_KEY_1=your_nvidia_nim_api_key
```

Start the development server and open the app:

```bash
npm run dev
```

Then open [http://localhost:3000](http://localhost:3000), register an account and complete your profile on `/profile` before using the other modules.

The full list of variables, including the optional model cascade and base-path settings, is in [`cv-assistant/docs/configuration.md`](./cv-assistant/docs/configuration.md).

## Documentation

All detailed documentation lives in [`cv-assistant/docs/`](./cv-assistant/docs/).

| Topic | Document |
|---|---|
| System architecture, request lifecycle and module map | [`docs/architecture.md`](./cv-assistant/docs/architecture.md) |
| Data models and the MongoDB schema | [`docs/data-models.md`](./cv-assistant/docs/data-models.md) |
| HTTP API reference (every route) | [`docs/api-reference.md`](./cv-assistant/docs/api-reference.md) |
| AI layer: model tiers, providers, key rotation, checks | [`docs/ai-layer.md`](./cv-assistant/docs/ai-layer.md) |
| Environment variables and configuration | [`docs/configuration.md`](./cv-assistant/docs/configuration.md) |
| Deployment, operations and troubleshooting | [`docs/deployment.md`](./cv-assistant/docs/deployment.md) |
| Testing, scripts and manual QA | [`docs/testing.md`](./cv-assistant/docs/testing.md) |
| Verification run of 7 November 2026 (a dated record) | [`docs/verification-run.md`](./cv-assistant/docs/verification-run.md) |
| Contributing and the codebase conventions | [`docs/contributing.md`](./cv-assistant/docs/contributing.md) |
| Profile | [`docs/features/profile.md`](./cv-assistant/docs/features/profile.md) |
| Documents | [`docs/features/documents.md`](./cv-assistant/docs/features/documents.md) |
| Resume Lab | [`docs/features/resume-studio.md`](./cv-assistant/docs/features/resume-studio.md) |
| Cover letters and employer answers | [`docs/features/cover-letter-generate.md`](./cv-assistant/docs/features/cover-letter-generate.md) |
| Find jobs | [`docs/features/job-search.md`](./cv-assistant/docs/features/job-search.md) |
| My jobs | [`docs/features/control-room.md`](./cv-assistant/docs/features/control-room.md) |
| Auto Apply (user-facing) | [`docs/features/auto-apply.md`](./cv-assistant/docs/features/auto-apply.md) |
| Auto Apply engine (backend) | [`docs/features/auto-apply-engine.md`](./cv-assistant/docs/features/auto-apply-engine.md) |
| Application agent | [`docs/features/application-agent.md`](./cv-assistant/docs/features/application-agent.md) |
| Product and design notes | [`PRODUCT.md`](./cv-assistant/PRODUCT.md), [`DESIGN.md`](./cv-assistant/DESIGN.md) |
| Auto Apply quality metrics | [`docs/auto-apply-quality-metrics.md`](./cv-assistant/docs/auto-apply-quality-metrics.md) |
| Fit check pipeline | [`docs/career-evaluation-pipeline.md`](./cv-assistant/docs/career-evaluation-pipeline.md) |

## Scripts

Run these from `cv-assistant/`:

| Command | What it does |
|---|---|
| `npm run dev` | Start the development server on port 3000 |
| `npm run build` | Build for production |
| `npm run start` | Serve the production build |
| `npm run lint` | Run ESLint |
| `npm run test:unit` | Career unit tests |
| `npm run test:search` | Job search tests |
| `npm run test:ai` | AI layer tests |
| `npm run test:auto-apply` | Auto Apply and letter rules |
| `npm run test:generate` | Letters, questions, claim check and Resume Lab PDFs |
| `npm run test:security` | Input, sign-in, route protection, address checks and approval rules |
| `npm run test:jev` | The optional Jev decisions and their masking |
| `npm run test:jobs` | Tracker, account and profile routes (needs a test MongoDB) |
| `npm run test:documents` | Documents (needs a test MongoDB and Chromium) |
| `npm run test:ledger` | One submission per posting (needs a test MongoDB and Chromium) |
| `npm run test:agent` | The application agent on forms served from this machine |
| `npm run agent` | Run the application agent for the hosted site from this computer |
| `npm run verify:career` | Lint, career tests and Auto Apply tests together |
| `npm run eval:letters` | Cover letter regression eval (needs a live model key) |

See [`docs/testing.md`](./cv-assistant/docs/testing.md) for what each suite covers and the optional live browser scripts.

## Deployment

The app is set up for Vercel (`cv-assistant/vercel.json`). Configure the environment variables in the Vercel project before the first deploy. Auto Apply runs continue after the response is sent, so the plan must allow functions of 300 seconds. Read [`docs/deployment.md`](./cv-assistant/docs/deployment.md) before you rely on it in production, in particular the notes on rate limiting, function durations and native modules.

## Contributing

1. Fork the repository and create a branch.
2. Read [`docs/contributing.md`](./cv-assistant/docs/contributing.md) for the conventions.
3. Run `npx tsc --noEmit`, `npm run lint` and the relevant test suites before you open a pull request.
4. Open a pull request against `main`.

Report issues on [GitHub Issues](https://github.com/Lelekhoa1812/CVA/issues).

## Licence

This project is licensed under the Apache License 2.0. See [LICENSE.txt](./LICENSE.txt).

---

Built with Next.js, TypeScript and NVIDIA NIM.
