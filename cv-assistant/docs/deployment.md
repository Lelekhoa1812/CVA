# Deployment and operations

The app is set up for Vercel. It also runs as a normal Node.js server.

## Contents

1. [What you need](#1-what-you-need)
2. [Vercel](#2-vercel)
3. [Your own server](#3-your-own-server)
4. [Base path](#4-base-path)
5. [Function durations](#5-function-durations)
6. [Native and packaged files](#6-native-and-packaged-files)
7. [Security](#7-security)
8. [Operations](#8-operations)
9. [Troubleshooting](#9-troubleshooting)

## 1. What you need

| Item | Notes |
|---|---|
| Node.js 22 | The version that CI uses |
| MongoDB | Any server the app can reach. The database name is `cv_assistant` |
| `MONGO_URI`, `JWT_SECRET` | Required |
| One model key | `NVIDIA_NIM_API_KEY_1`, or a fallback provider. AI features fail without it |

For password reset emails also set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` and `APP_URL` (the public address of the app). Without them the reset page says email may not be available.

Every variable is in the [configuration reference](configuration.md).

## 2. Vercel

1. Create a project from the repository and set its root directory to `cv-assistant`.
2. Set the variables for Production, and for Preview if you use it. Give Preview its own database.
3. Allow the project to reach your MongoDB server.
4. Set `CRON_SECRET` for Production: at least 16 random letters and digits, no spaces. Redeploy after setting it.
5. Deploy. `vercel.json` sets the commands, the output folder and one schedule.

The schedule calls `GET /api/cron/sweep` every 15 minutes, the shortest interval that the free Hobby plan accepts. It finishes documents and Auto Apply preparation whose browser tab was closed, and checks saved searches with alerts. Without `CRON_SECRET` the endpoint refuses every call, so none of this happens. On Pro the interval can be shorter, for example `*/5 * * * *`. If the app is mounted under a base path, add that path in front of `/api/cron/sweep` in `vercel.json`. The file uses [Vercel Schedules](https://vercel.com/docs/schedules), which is in beta. The older `crons` setting may run only once a day on Hobby, and a deployment that asks for more fails.

- Do not set `AUTO_APPLY_AGENT` or `CVA_ALLOW_PRIVATE_FETCH`. The first is ignored there and the second removes a protection.
- `.vercelignore` keeps environment files, `node_modules` and `.next` out of uploads.
- The application agent does not run on Vercel. A person runs `npm run agent` on their own computer with the same `MONGO_URI`. See [Application agent](features/application-agent.md).

## 3. Your own server

```bash
cd cv-assistant
npm ci
npm run build
npm run start -- -p 3000
```

- Documents needs a browser to print designed pages: `npx playwright-core install chromium-headless-shell`, or set `DOCUMENTS_CHROMIUM_PATH`. Without one, documents use the plain printer.
- Put the server behind HTTPS. In production the sign-in cookie is `Secure`, so sign-in does not work over plain HTTP on another host.
- Pass on `Host` and `X-Forwarded-Host`. The cross-site check compares them with the `Origin` header.
- Set `X-Forwarded-For` at the proxy and drop any value the client sent. Sign-in limits are counted by the first address in it.

## 4. Base path

Set `NEXT_PUBLIC_BASE_PATH=/cva` before `npm run build` to serve the app under `/cva`. Pages, API and redirects all move. A change needs a new build. Client code must build API addresses with `buildApiUrl` in `src/lib/api.ts`, or use the helpers in `src/lib/client.ts`.

## 5. Function durations

37 of the 72 route files set their own `maxDuration`. The other 35 do not, so the platform default applies to them; the [route summary](api-reference.md#2-route-summary) shows a dash for each. The table below lists the values that are set.

| Seconds | Used by |
|---|---|
| 300 | Auto Apply runs, preparation, letters and agent; documents; studio letters and answers; search; account deletion |
| 180 | Interview questions |
| 120 | Profile save, CV import, resume PDF, fit check, export |
| 60 | Other routes that call a model or read a page |

The plan must allow 300 seconds. With less, long runs stop early. An Auto Apply run then shows that it stopped, and a document turn is picked up by the next request.

Work started with `after()` counts towards the same limit. It is used for Auto Apply runs, the agent on a local server, profile summaries and the later passes of an account deletion.

## 6. Native and packaged files

| Package | Used for |
|---|---|
| `bcrypt` | Password hashes. Kept outside the bundle |
| `@napi-rs/canvas` | Pictures of PDF pages |
| `pdfjs-dist` | Reading PDFs. Its worker file is opened by path |
| `@sparticuz/chromium` with `playwright-core` | Printing documents on a host |
| `@fontsource/*` and `public/fonts/` | Fonts in PDFs |

`outputFileTracingIncludes` in `next.config.ts` lists the files that a deployment must carry. If you add a route that prints or reads PDFs, add it there. CI prints one page with the packaged Chromium inside the system image that hosted functions use.

## 7. Security

| Layer | What it does |
|---|---|
| Session | Signed cookie with a session version. See [Architecture](architecture.md#5-sign-in-and-sessions) |
| Ownership | Every query includes the signed-in user's id |
| Cross-site requests | State-changing API calls from another origin get `403` |
| Headers | `nosniff`, same-origin framing, referrer and permission policies. Production adds HSTS and a content security policy |
| Input | Body size limits and schema checks |
| Page fetching | Private and local addresses are refused, also after a redirect |
| Rate limits | Per account, or per address for sign-in. Counted in MongoDB, so instances share them |
| Prompts | Adverts and CV text are passed as marked data |

Know these limits:

- When MongoDB is unavailable or takes over 2 seconds, rate limits fall back to a count in each instance. Use the platform's firewall for a hard limit.
- The content security policy allows inline scripts and styles, because Next.js needs them without nonces.
- Plain sign-out clears one browser's cookie. To end every session, use "sign out other devices" or change the password.
- CV, profile and job text is sent to the model provider that answers. Set `AI_FALLBACK_PROVIDERS=none` to use NVIDIA NIM only.
- Changing `JWT_SECRET` signs everyone out.

## 8. Operations

- **Start-up:** the log shows how many different NIM keys are set, or a warning that there are none.
- **Health:** there is no health route. `GET /api/profile` without a cookie returns `401` when the app is up. That does not test the database.
- **Backups:** back up the `cv_assistant` database. Documents and prepared resumes are stored in it.
- **Growth:** nothing expires by itself. See [Retention](data-models.md#retention-and-ownership).

| Log line | Meaning |
|---|---|
| `[ai] provider=... model=... outcome=... ms=...` | One model attempt. `AI_LOG=off` silences it |
| `[jev] decision=... outcome=... questions=...` | One Jev decision. `JEV_LOG=0` silences it |
| `route failed` | An unexpected error in a route |
| `document run step ... failed` | A document step failed and may be tried again |
| `auto-apply heartbeat failed` | The run could not report progress |
| `account sweep failed` | A later pass of an account deletion failed |

The two attempt logs hold names, outcomes and timings, never a prompt, an answer or a key.

## 9. Troubleshooting

| Problem | Likely cause and fix |
|---|---|
| `Missing MONGO_URI in environment` | The variable is not set for this environment |
| Requests wait 10 seconds, then fail | The database cannot be reached. Check its network rules. The next request tries again |
| Sign-in returns `500` | `JWT_SECRET` is missing, or the database is down |
| Sign-in works but the next page asks again | The cookie is `Secure` and the site is on plain HTTP |
| `Cross-site request refused` | A proxy changes `Host` without `X-Forwarded-Host` |
| `No AI provider is configured` | No model key is set |
| AI features are slow or fail in bursts | Keys are resting after `429`. Add keys, or look at the `[ai]` lines |
| Documents look plain and say so | Chromium did not start. Install it or check `DOCUMENTS_CHROMIUM_PATH` |
| A PDF returns `422` | The text has characters that the PDF fonts cannot draw |
| Auto Apply says that the last run stopped early | The function reached its time limit. Press the button it names |
| "The application agent is not running on your computer" | Start `npm run agent`, and check that `CVA_AGENT_USER` is the right account |
| Assets or API calls return `404` under a sub-path | `NEXT_PUBLIC_BASE_PATH` was not set at build time |
