import { createPool, migrate } from './db.js';
import { createApp } from './app.js';
import { produceBall } from './simulator.js';
import { startCommentary } from './groq.js';

const pool = createPool();
await migrate(pool);
const { server, realtime } = createApp(pool, process.env.JWT_SECRET);
const port = Number(process.env.PORT || 3000);
let timer;
let running = false;
const stopCommentary = startCommentary(pool, realtime);
async function tick() {
  if (running) return;
  running = true;
  try {
    const ball = await produceBall(pool);
    if (ball) realtime.publish(ball);
  } catch (error) {
    console.error('Simulator tick failed:', error.message);
  } finally { running = false; }
}
server.listen(port, '0.0.0.0', () => {
  console.log(`KrikBuzz listening on port ${port}`);
  if (process.env.SIMULATOR_ENABLED !== 'false') {
    void tick();
    timer = setInterval(tick, 2950);
  }
});
async function shutdown() {
  clearInterval(timer);
  stopCommentary();
  realtime.close();
  server.close(async () => { await pool.end(); process.exit(0); });
}
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
