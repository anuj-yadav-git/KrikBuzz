# KrikBuzz

A mobile-first cricket match centre built with React, Vite, Express, PostgreSQL and WebSockets. The demo simulator persists deliveries and resumes its sequence after a restart.

## Status

Day 1 is implemented. Authentication, role checks, persisted simulation, score calculation, REST endpoints and WebSocket replay are available. Predictions, leaderboard, chat, AI commentary and Ask are planned for Day 2. Deployment and the 50-client acceptance test are planned for Day 3.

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

Sign up in the app to create a fan account. To provision an admin, set a unique `ADMIN_EMAIL` and `ADMIN_PASSWORD` in the local environment or private `.env`, then run `npm run admin`. This command can reset an existing account with that email to admin. Remove the admin password from the environment afterward. No shared test credentials are committed.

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

A ball contains id, matchId, seq, innings, over (zero-based), batter, bowler, runs, extras, extraType, wicket, legal, commentary, commentarySource, score and createdAt. Score contains innings, team, runs, wickets, legalBalls, overs and runRate. Tokens expire after one hour. Invalid authentication returns 401, insufficient roles 403, unknown matches 404, and duplicate emails 409.

## Git and secrets

The remote is `https://github.com/anuj-yadav-git/KrikBuzz.git`. After editing, use `git status`, `git add <files>`, `git commit -m "Describe the change"` and `git push`. On first push, use `git push -u origin main`. GitHub may open a browser for Git Credential Manager sign-in. Never commit `.env`, tokens, passwords or database URLs containing credentials. Review staged changes before committing.

## AI usage log

Day 1 uses deterministic factual commentary. Groq integration and its usage log are pending Day 2. Free quotas cannot guarantee individual AI commentary for every delivery.

## Hosting limitations

The planned zero-spend deployment uses Render Free and free PostgreSQL. Free web services can sleep after inactivity, stopping the simulator until restart. Free databases expire after 30 days. Verify current availability and expiry when deploying, and export data before expiry. Continuous uptime is unverified.
