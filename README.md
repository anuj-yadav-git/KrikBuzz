# KrikBuzz

A mobile-first cricket match centre built with React, Vite, Express, PostgreSQL and WebSockets. The demo simulator persists deliveries and resumes its sequence after a restart.

## Status

Days 1–3 implementation and local automated checks are complete. Authentication, simulation, replay, predictions, leaderboard, chat and grounded questions are available. Commentary runs without a provider key. Deployment and public verification remain pending. See [RELEASE.md](RELEASE.md).

## Local setup

Requirements are Node.js 22.16 or later, npm and PostgreSQL. Create an empty database named `krikbuzz` with a user that can create tables.

1. Run `npm ci`.
2. Copy `.env.example` to `.env` and set `DATABASE_URL` to your database connection string.
3. Set `JWT_SECRET` to a random value of at least 32 characters. You can generate one with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.
4. Run `npm run migrate`. The server also applies pending migrations at startup.
5. Run `npm run dev` in one terminal and `npm run dev:client` in another. Open the Vite URL printed in the second terminal.

On Windows, use `npm.cmd` if PowerShell blocks `npm.ps1`. For a production build, run `npm run build` followed by `npm start`. Set environment variables in the shell or hosting environment for `npm start`.

The server listens on port 3000 by default. If you change `PORT`, update the Vite proxy in `client/vite.config.js` to match. Set `SIMULATOR_ENABLED=false` to disable automatic deliveries for tests.

## Accounts

Sign up in the app to create a fan account. To provision an admin, set a unique `ADMIN_EMAIL` and `ADMIN_PASSWORD` in the local environment or private `.env`, then run `npm run admin`. This command can reset an existing account with that email to admin. Remove the admin password from the environment afterward. Admin credentials are never included in the repository.

### Local test login

With `DATABASE_URL` pointing to your local PostgreSQL database, run `npm run seed:demo`. Then sign in with:

| Field | Value |
| --- | --- |
| Email | `fan-demo@example.com` |
| Password | `local-fan-demo-2026` |
| Role | Fan |

The command leaves existing accounts unchanged and refuses non-local databases. These disposable credentials are for local testing only. For the public demo, create a fresh fan account through signup.

## Tests

Run `npm test` for unit tests. To include integration tests, set `TEST_DATABASE_URL` to a PostgreSQL database where the test user can create and drop schemas, then run `npm test`. The test creates and removes its own uniquely named schema. Without this variable the integration test is skipped. Run `npm run build` and `npm run lint --workspace=client` to check the client.

## API

All bodies and responses are JSON. Protected routes use `Authorization: Bearer <token>`.

| Route | Behavior |
| --- | --- |
| `GET /api/health` | Returns `{ "status": "ok" }`. |
| `POST /api/auth/signup` | Accepts email, password and name. Returns token and user with id, email, name and role. |
| `POST /api/auth/login` | Accepts email and password. Returns token and user. |
| `GET /api/matches` | Returns `{ matches: [...] }` with id, teams, lastSeq and current score. |
| `GET /api/matches/:id/balls?since=<seq>` | Returns up to 500 balls strictly after the cursor, ascending. Repeat using the last returned seq for more. |
| `WS /ws?matchId=<id>&since=<seq>` | Replays stored balls and then streams `type: "ball"` messages. |
| `POST /api/matches/:id/simulate` | Admin only. Commits and broadcasts one delivery. |
| `POST /api/matches/:id/predictions` | Authenticated. Accepts innings, zero-based over and bucket (`0-5`, `6-10`, `11+`). |
| `GET /api/matches/:id/leaderboard` | Returns ranked users and points. |
| `POST /api/matches/:id/chat` | Authenticated. Accepts text and returns the accepted message. |
| `GET /api/matches/:id/chat` | Returns the latest 50 messages. |
| `POST /api/matches/:id/ask` | Authenticated. Accepts question and returns answer. Supports score, wickets and top scorer. |

A ball contains id, matchId, seq, innings, over (zero-based), batter, bowler, runs, extras, extraType, wicket, legal, commentary, commentarySource, score and createdAt. Score contains innings, team, runs, wickets, legalBalls, overs and runRate. Tokens expire after one hour. Invalid authentication returns 401, insufficient roles 403, unknown matches 404, and duplicate emails 409.

## Git and secrets

The remote is `https://github.com/anuj-yadav-git/KrikBuzz.git`. After editing, use `git status`, `git add <files>`, `git commit -m "Describe the change"` and `git push`. On first push, use `git push -u origin main`. GitHub may open a browser for Git Credential Manager sign-in. Never commit `.env`, tokens, passwords or database URLs containing credentials. Review staged changes before committing.

## AI usage log

Immediate commentary uses locally authored, factual templates in `server/commentary-templates.json`, with a factual fallback. These templates were reviewed locally and have not been generated by Groq. A background worker can request validated ball-specific lines in batches when `GROQ_API_KEY` is configured. Only accepted lines are marked `ai_generated`. The daily request cap defaults to 100, with 30% reserved for moderation. Provider failures retain the immediate line. Live Groq access has not been verified without a key.

Use a free-tier key and leave paid usage disabled. Set the model and cap in the environment. Moderation falls back to a conservative vocabulary allowlist when the provider is unavailable. Unknown words or punctuation are rejected with 422 during fallback. Provider-approved messages can use broader vocabulary. Ask uses stored statistics and fixed supported questions without a model.

Predictions lock when the first delivery of the target over is recorded, including a wide or no-ball. After six legal balls, correct buckets earn 10 points and adjacent buckets earn 3. Chat permits five accepted messages per user per rolling ten seconds. Ask permits ten requests per user per minute.

## Hosting limitations

The planned zero-spend deployment uses Render Free and free PostgreSQL. Free web services can sleep after inactivity, stopping the simulator until restart. Free databases expire after 30 days. Verify current availability and expiry when deploying, and export data before expiry. Continuous uptime is unverified.
