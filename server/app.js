import express from 'express';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { installAuthRoutes, requireAuth, validateSecret } from './auth.js';
import { attachRealtime, parseSeq } from './realtime.js';
import { produceBall, serializeBall } from './simulator.js';
import { installFeatures } from './features.js';

export function createApp(pool, secret) {
  validateSecret(secret);
  const app = express();
  const server = createServer(app);
  const realtime = attachRealtime(server, pool);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '16kb' }));
  app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));
  app.get('/api/time', (_req, res) => {
    res.set('Cache-Control', 'no-store').json({ serverTime: Date.now() });
  });
  installAuthRoutes(app, pool, secret);
  installFeatures(app, pool, secret, realtime);
  app.get('/api/matches', async (_req, res) => {
    const rows = (await pool.query(`SELECT m.*, b.score FROM matches m
      LEFT JOIN LATERAL (SELECT score FROM balls WHERE match_id=m.id ORDER BY seq DESC LIMIT 1) b ON true
      ORDER BY m.id`)).rows;
    res.json({ matches: rows.map(m => ({ id: m.id, homeTeam: m.home_team, awayTeam: m.away_team,
      lastSeq: Number(m.last_seq), score: m.score })) });
  });
  app.get('/api/matches/:id/balls', async (req, res) => {
    const since = parseSeq(req.query.since);
    if (since === null) return res.status(400).json({ error: 'Invalid sequence' });
    if (!(await pool.query('SELECT 1 FROM matches WHERE id=$1', [req.params.id])).rowCount)
      return res.status(404).json({ error: 'Match not found' });
    const rows = (await pool.query(
      'SELECT * FROM balls WHERE match_id=$1 AND seq>$2 ORDER BY seq LIMIT 500', [req.params.id, since])).rows;
    res.json({ balls: rows.map(serializeBall) });
  });
  app.post('/api/matches/:id/simulate', requireAuth(pool, secret, true), async (req, res) => {
    const ball = await produceBall(pool, req.params.id, true);
    if (!ball) return res.status(404).json({ error: 'Match not found' });
    realtime.publish(ball);
    res.json({ ball });
  });
  app.use('/api', (_req, res) => res.status(404).json({ error: 'Endpoint not found' }));
  const dist = fileURLToPath(new URL('../client/dist/', import.meta.url));
  app.use(express.static(dist));
  app.get('/{*path}', (req, res, next) => {
    const index = join(dist, 'index.html');
    if (req.accepts('html') && existsSync(index)) return res.sendFile(index);
    next();
  });
  app.use((error, _req, res, _next) => {
    console.error(error.message);
    const status = [400, 404, 409, 422, 429].includes(error.status) ? error.status : 500;
    res.status(status).json({ error: status === 500 ? 'Internal server error' : error.message });
  });
  return { app, server, realtime };
}
