import { WebSocketServer, WebSocket } from 'ws';
import { serializeBall } from './simulator.js';

export function parseSeq(value) {
  if (value === null || value === undefined || value === '') return 0;
  if (typeof value !== 'string' || !/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) return null;
  return Number(value);
}

export function attachRealtime(server, pool) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 });
  const subscribers = new Set();
  function send(ws, data) {
    if (ws.readyState !== WebSocket.OPEN) return;
    if (ws.bufferedAmount > 1024 * 1024) { ws.close(1013, 'Reconnect to replay'); return; }
    ws.send(JSON.stringify(data));
  }
  function deliver(sub, ball) {
    if (ball.seq <= sub.last) return;
    send(sub.ws, { type: 'ball', ...ball });
    sub.last = ball.seq;
  }
  function publish(ball) {
    for (const sub of subscribers) {
      if (sub.matchId !== ball.matchId) continue;
      if (sub.replaying) sub.buffer.push(ball);
      else deliver(sub, ball);
    }
  }
  server.on('upgrade', async (req, socket, head) => {
    const url = new URL(req.url, 'http://localhost');
    const matchId = url.searchParams.get('matchId');
    const since = parseSeq(url.searchParams.get('since'));
    function reject(status) { socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\n\r\n`); }
    if (url.pathname !== '/ws' || !matchId || since === null) return reject('400 Bad Request');
    try {
      if (!(await pool.query('SELECT 1 FROM matches WHERE id=$1', [matchId])).rowCount)
        return reject('404 Not Found');
      wss.handleUpgrade(req, socket, head, ws => wss.emit('connection', ws, { matchId, since }));
    } catch { reject('503 Service Unavailable'); }
  });
  wss.on('connection', async (ws, { matchId, since }) => {
    const sub = { ws, matchId, last: since, replaying: true, buffer: [] };
    subscribers.add(sub);
    ws.on('error', () => ws.close());
    ws.on('close', () => subscribers.delete(sub));
    try {
      const high = Number((await pool.query('SELECT last_seq FROM matches WHERE id=$1', [matchId])).rows[0].last_seq);
      if (since > high) { ws.close(1008, 'Cursor ahead of match'); return; }
      while (sub.last < high && ws.readyState === WebSocket.OPEN) {
        const rows = (await pool.query(
          'SELECT * FROM balls WHERE match_id=$1 AND seq>$2 AND seq<=$3 ORDER BY seq LIMIT 500',
          [matchId, sub.last, high])).rows;
        if (!rows.length) throw new Error('Missing replay records');
        for (const row of rows) deliver(sub, serializeBall(row));
      }
      sub.buffer.sort((a, b) => a.seq - b.seq);
      for (const ball of sub.buffer) deliver(sub, ball);
      sub.buffer = [];
      sub.replaying = false;
    } catch (error) {
      console.error('Replay failed:', error.message);
      ws.close(1011, 'Replay failed');
    }
  });
  function publishEvent(matchId, event) {
    for (const sub of subscribers) if (sub.matchId === matchId) send(sub.ws, event);
  }
  return { publish, publishEvent, close: () => { for (const sub of subscribers) sub.ws.terminate(); wss.close(); } };
}
