# Release checklist

## Local verification

- Six unit and PostgreSQL integration tests passed.
- Production client build and lint passed.
- The 50-client WebSocket test measured three live deliveries. Maximum estimated latency was 16 ms with 22 ms clock uncertainty. Ten clients reconnected and received ordered, gap-free replay followed by live traffic.
- These results were measured locally. Render performance and cold starts remain unverified.

Start the server with simulation enabled, then run `npm run test:live` in another terminal. Set `TEST_BASE_URL` to the service origin to test a deployed instance. The test takes roughly 20 seconds. It estimates clock offset using `/api/time`. The server timestamps live events immediately after the database commit resolves.

## Deployment when approved

No Render resources have been created for this release. The repository includes a `render.yaml` blueprint for a Free web service and Free Postgres in the same region.

1. Connect the GitHub repository to Render and select a Blueprint from `main`.
2. Review the resource plans and billing limits before applying. Keep both resources Free and paid usage disabled.
3. The blueprint generates a JWT secret and uses the database's internal connection URL. `PGSSL=disable` applies to this private internal connection. Use TLS for external connections.
4. Optionally set `GROQ_API_KEY` privately in the service environment using a free-tier key. Keep paid API usage disabled.
5. The build runs `npm ci && npm run build`. The start command is `npm start`. Migrations run at startup.

## Public verification pending

- Open the service URL in a private browser window.
- Check signup, login, predictions, chat and Ask.
- Check narrow-screen layout, keyboard navigation and error states.
- Run `npm run test:live` against the public origin. Record latency, clock uncertainty, failures and cold-start behavior.
- Restart the service and verify sequence continuity.
- Export the database before expiry.
- Verify live Groq calls if a key is configured.

## Free-tier limits and secrets

Render documents sleep after 15 minutes of inactivity, shared monthly free instance hours and 30-day free Postgres expiry. The simulator stops while the service sleeps. Review current limits in the [Render Free documentation](https://render.com/docs/free).

Keep environment files, database credentials, API keys and JWT secrets out of Git. Review staged changes and scan Git history for secrets before public releases.
