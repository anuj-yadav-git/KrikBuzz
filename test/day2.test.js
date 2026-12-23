import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import pg from 'pg';
import { WebSocket } from 'ws';
import { migrate } from '../server/db.js';
import { createApp } from '../server/app.js';
import { produceBall } from '../server/simulator.js';
import { bucketFor, predictionPoints } from '../server/features.js';
import { allowedLines, validateLines, localSafe, templateLine } from '../server/groq.js';

test('bucket boundaries, adjacent points and safe commentary validation', () => {
  assert.deepEqual([0,5,6,10,11].map(bucketFor), ['0-5','0-5','6-10','6-10','11+']);
  assert.equal(predictionPoints('0-5','11+'), 0);
  assert.equal(predictionPoints('6-10','11+'), 3);
  assert.equal(predictionPoints('11+','11+'), 10);
  const ball = { id: '1', runs: 4, extras: 0 };
  assert.ok(allowedLines(ball).includes('4 runs scored.'));
  assert.ok(allowedLines(ball).includes('Four! A boundary for the batter.'));
  assert.ok(allowedLines({ runs: 0, extras: 1, extra_type: 'wide' }).includes('wide adds 1 run.'));
  assert.ok(allowedLines({ runs: 6, extras: 0 }).includes('A maximum! Six runs added.'));
  assert.deepEqual(validateLines([{id:'1',line:'6 runs scored.'},{id:'2',line:'4 runs scored.'}], [ball]), []);
  assert.equal(localSafe('Great ball!'), true);
  assert.equal(localSafe('hii'), true);
  assert.equal(localSafe('I will hurt you'), false);
  assert.equal(templateLine({ runs: 4, extras: 0 }), '4 runs scored.');
  assert.equal(templateLine({ runs: 0, extras: 1, extraType: 'wide' }), 'wide adds 1 run.');
});

test('Day 2 concurrent predictions, scoring, chat limits and grounded answers', {
  skip: !process.env.TEST_DATABASE_URL, timeout: 30000,
}, async () => {
  const connectionString = process.env.TEST_DATABASE_URL;
  const schema = 'test_' + randomUUID().replaceAll('-', '');
  const root = new pg.Pool({ connectionString });
  await root.query(`CREATE SCHEMA ${schema}`);
  const pool = new pg.Pool({ connectionString, options: `-c search_path=${schema}` });
  let server, realtime, ws;
  const oldKey = process.env.GROQ_API_KEY;
  delete process.env.GROQ_API_KEY;
  try {
    await migrate(pool);
    ({ server, realtime } = createApp(pool, 'day2-secret-'.repeat(4)));
    server.listen(0, '127.0.0.1'); await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}`;
    async function post(path, body, token) {
      return fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json',
        Authorization: 'Bearer ' + (token || '') }, body: JSON.stringify(body) });
    }
    const { token } = await (await post('/api/auth/signup', { email:'fan@example.com', name:'Fan', password:'password123' })).json();
    const prefix = '/api/matches/demo/';
    const predictions = await Promise.all(Array.from({length: 5}, () => post(prefix+'predictions', { innings:1, over:0, bucket:'6-10' }, token)));
    assert.deepEqual(predictions.map(r => r.status).sort(), [201,409,409,409,409]);
    for (let i=0;i<7;i++) await produceBall(pool, 'demo', true);
    const leaders = await (await fetch(base+prefix+'leaderboard')).json();
    assert.equal(leaders.leaderboard[0].points, 3);
    assert.equal((await post(prefix+'predictions', { innings:1, over:0, bucket:'0-5' }, token)).status, 409);
    ws = new WebSocket(base.replace('http:', 'ws:')+'/ws?matchId=demo&since=7');
    await once(ws, 'open');
    const chatEvent = new Promise(resolve => ws.on('message', raw => { const e=JSON.parse(raw); if(e.type==='chat') resolve(e); }));
    for (let i=0;i<5;i++) assert.equal((await post(prefix+'chat', {text:'Great ball!'}, token)).status, 201);
    assert.equal((await chatEvent).text, 'Great ball!');
    assert.equal((await post(prefix+'chat', {text:'Great ball!'}, token)).status, 429);
    assert.equal((await post(prefix+'chat', {text:'I will hurt you'}, token)).status, 422);
    const answer = await (await post(prefix+'ask', {question:'score'}, token)).json();
    assert.match(answer.answer, /15\/0/);
    assert.equal((await post(prefix+'ask', {question:'Who will win?'}, token)).status, 422);
  } finally {
    if (oldKey !== undefined) process.env.GROQ_API_KEY = oldKey;
    ws?.terminate(); realtime?.close();
    if (server) await new Promise(resolve => server.close(resolve));
    await pool.end(); await root.query(`DROP SCHEMA ${schema} CASCADE`); await root.end();
  }
});
