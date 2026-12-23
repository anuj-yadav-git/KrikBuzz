import { WebSocket } from 'ws';
import { performance } from 'node:perf_hooks';

const base = (process.env.TEST_BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
const count = 50;
const timeout = Number(process.env.TEST_TIMEOUT_MS || 90000);
const sockets = new Set();
const clients = [];
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function get(path) {
  const response = await fetch(base + path, { signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return response.json();
}
async function waitFor(test, label) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const result = await test();
    if (result) return result;
    await sleep(100);
  }
  throw new Error('Timed out: ' + label);
}
function connect(since) {
  const ws = new WebSocket(base.replace(/^http/, 'ws') + '/ws?matchId=demo&since=' + since);
  sockets.add(ws);
  const client = { ws, last: since, events: new Map(), error: null };
  ws.on('message', raw => {
    try {
      const ball = JSON.parse(raw);
      if (ball.type !== 'ball') return;
      if (ball.seq !== client.last + 1) throw new Error(`Gap after ${client.last}: ${ball.seq}`);
      client.last = ball.seq;
      client.events.set(ball.seq, { receivedAt: Date.now(), committedAt: ball.committedAt });
    } catch (error) { client.error = error; }
  });
  ws.on('error', error => { client.error = error; });
  ws.on('close', () => sockets.delete(ws));
  return client;
}
function checkErrors(list) {
  for (const c of list) if (c.error || c.ws.readyState === WebSocket.CLOSED)
    throw c.error || new Error('Unexpected socket closure');
}
try {
  const t0 = performance.timeOrigin + performance.now();
  const clock = await get('/api/time');
  const t1 = performance.timeOrigin + performance.now();
  const offset = clock.serverTime - (t0 + t1) / 2;
  const uncertainty = (t1 - t0) / 2;
  const match = (await get('/api/matches')).matches.find(m => m.id === 'demo');
  if (!match) throw new Error('Demo match missing');
  for (let i = 0; i < count; i++) clients.push(connect(match.lastSeq));
  await waitFor(() => { checkErrors(clients); return clients.every(c => c.ws.readyState === WebSocket.OPEN); }, 'connections');
  const start = (await get('/api/matches')).matches.find(m => m.id === 'demo').lastSeq;
  const seq = start + 1;
  await waitFor(() => { checkErrors(clients); return clients.every(c => c.events.has(seq + 2)); }, 'three live balls');
  const latencies = clients.flatMap(c => [seq, seq + 1, seq + 2].map(n => {
    const event = c.events.get(n);
    if (!event) throw new Error('Missing live sequence ' + n);
    if (!event.committedAt) throw new Error('Live event lacks commit timestamp');
    return event.receivedAt + offset - event.committedAt;
  }));
  const max = Math.max(...latencies);
  console.log(JSON.stringify({ clients: count, firstSeq: seq, ballsMeasured: 3, maxLatencyMs: Math.round(max),
    clockUncertaintyMs: Math.ceil(uncertainty), targetMs: 1000 }, null, 2));
  if (max + uncertainty > 1000) throw new Error('One-second latency target not verified');
  const disconnected = clients.slice(0, 10);
  for (const c of disconnected) c.ws.close();
  const checkpoint = seq + 4;
  await waitFor(() => { checkErrors(clients.slice(10)); return clients.slice(10).every(c => c.last >= checkpoint); }, 'offline deliveries');
  const resumed = disconnected.map(c => connect(c.last));
  await waitFor(() => { checkErrors(resumed); return resumed.every(c => c.last >= checkpoint + 1); }, 'replay and live');
  console.log('PASS: 50 clients received the live ball; 10 reconnected with ordered, gap-free replay.');
} catch (error) {
  console.error('FAIL:', error.message);
  process.exitCode = 1;
} finally {
  for (const ws of sockets) ws.terminate();
}
