import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import pg from 'pg';
import { WebSocket } from 'ws';
import { migrate } from '../server/db.js';
import { createApp } from '../server/app.js';
import { produceBall } from '../server/simulator.js';

test('auth, protected simulation, ordered replay and live delivery', {
  skip: !process.env.TEST_DATABASE_URL, timeout: 30000,
}, async () => {
  const connectionString = process.env.TEST_DATABASE_URL;
  const schema = 'test_' + randomUUID().replaceAll('-', '');
  const root = new pg.Pool({ connectionString });
  await root.query(`CREATE SCHEMA ${schema}`);
  const pool = new pg.Pool({ connectionString, options: `-c search_path=${schema}` });
  let server, realtime, ws;
  try {
    await migrate(pool);
    ({ server, realtime } = createApp(pool, 'test-secret-'.repeat(4)));
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}`;
    async function post(path, body, token) {
      return fetch(base + path, { method: 'POST', headers: {
        'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}),
      }, body: JSON.stringify(body) });
    }
    assert.deepEqual(await (await fetch(base + '/api/health')).json(), { status: 'ok' });
    const signup = await post('/api/auth/signup', { email: 'fan@example.com', name: 'Fan', password: 'test-password' });
    assert.equal(signup.status, 201);
    const { token, user } = await signup.json();
    assert.equal(user.role, 'fan');
    assert.equal((await post('/api/auth/login', { email: user.email, password: 'test-password' })).status, 200);
    assert.equal((await post('/api/auth/login', { email: user.email, password: 'wrong' })).status, 401);
    assert.equal((await post('/api/matches/demo/simulate', {})).status, 401);
    assert.equal((await post('/api/matches/demo/simulate', {}, 'invalid')).status, 401);
    assert.equal((await post('/api/matches/demo/simulate', {}, token)).status, 403);
    await pool.query("UPDATE users SET role='admin' WHERE id=$1", [user.id]);
    assert.equal((await post('/api/matches/demo/simulate', {}, token)).status, 200);
    await produceBall(pool, 'demo', true);
    const replay = await (await fetch(base + '/api/matches/demo/balls?since=0')).json();
    assert.deepEqual(replay.balls.map(b => b.seq), [1, 2]);
    assert.equal((await fetch(base + '/api/matches/missing/balls')).status, 404);
    ws = new WebSocket(base.replace('http:', 'ws:') + '/ws?matchId=demo&since=0');
    const received = [];
    const complete = new Promise((resolve, reject) => {
      ws.on('message', raw => { received.push(JSON.parse(raw)); if (received.length === 3) resolve(); });
      ws.on('error', reject);
    });
    await once(ws, 'open');
    const ball = await produceBall(pool, 'demo', true);
    realtime.publish(ball);
    await complete;
    assert.deepEqual(received.map(b => b.seq), [1, 2, 3]);
    assert.ok(received.every(b => b.type === 'ball'));
    ws.close();
    await once(ws, 'close');
    await produceBall(pool, 'demo', true);
    await produceBall(pool, 'demo', true);
    ws = new WebSocket(base.replace('http:', 'ws:') + '/ws?matchId=demo&since=3');
    const resumed = [];
    await new Promise((resolve, reject) => {
      ws.on('message', raw => { resumed.push(JSON.parse(raw)); if (resumed.length === 2) resolve(); });
      ws.on('error', reject);
    });
    assert.deepEqual(resumed.map(b => b.seq), [4, 5]);
    assert.equal(resumed[0].score.legalBalls, 4);
    assert.equal(resumed[1].score.legalBalls, 4);
  } finally {
    ws?.terminate(); realtime?.close();
    if (server) await new Promise(resolve => server.close(resolve));
    await pool.end();
    await root.query(`DROP SCHEMA ${schema} CASCADE`);
    await root.end();
  }
});
