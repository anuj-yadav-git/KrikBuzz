# Architecture

~~~text
React / Vite ── HTTP + WebSocket ── Express / ws
                                      │
                                 PostgreSQL
                                      │
                               Simulator tick
~~~

Express serves the built client in production. During development Vite proxies API and WebSocket traffic to Express. PostgreSQL is the source of truth.

## Data model

Users have a unique normalized email, bcrypt password hash and server-controlled role. Matches hold the latest sequence and timestamp. Innings belong to matches. Balls have a unique match/sequence pair, delivery facts, a derived score snapshot and commentary source. Predictions, chat messages, commentary jobs, provider usage and question rate limits are stored in PostgreSQL.

## Delivery flow

The simulator locks the match row in a transaction, checks its last tick time, inserts a ball, derives the innings score from stored deliveries, writes a commentary job and advances the sequence. It broadcasts only after commit. A new innings starts after 120 legal balls or ten wickets. Wides and no-balls add runs and do not advance the legal-ball count.

WebSocket subscribers are registered before reading the high-water mark. Replay is sent in sequence through that mark, followed by buffered live events above it. Clients persist the last applied sequence and reconnect with exponential backoff.

Prediction insertion and simulator ticks share the match row lock. Over scoring is transactional and only updates unscored predictions. Chat and commentary updates use separate WebSocket events. The worker claims jobs with row locks, validates lines against their individual delivery facts and preserves immediate templates on provider failure. Questions use stored statistics.

## Trade-offs

The initial deployment targets one service instance. Database row locking prevents duplicate simulator ticks, but the in-memory broadcast hub only reaches clients on the same instance. Scaling requires shared pub/sub and a single simulator leader. Score snapshots simplify replay and client rendering. The free-only hosting plan can sleep, and background AI capacity is limited by provider quotas.
