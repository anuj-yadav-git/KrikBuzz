import { transaction } from './db.js';
import { requireAuth } from './auth.js';
import { moderate } from './groq.js';

export function bucketFor(runs) { return runs <= 5 ? '0-5' : runs <= 10 ? '6-10' : '11+'; }
export function predictionPoints(predicted, actual) {
  const buckets = ['0-5', '6-10', '11+'];
  const distance = Math.abs(buckets.indexOf(predicted) - buckets.indexOf(actual));
  return distance === 0 ? 10 : distance === 1 ? 3 : 0;
}
export function nextOver(score) {
  if (!score) return { innings: 1, over: 0 };
  if (score.legalBalls >= 120 || score.wickets >= 10) return { innings: score.innings + 1, over: 0 };
  // Once any delivery starts an over, including a wide, it is locked.
  return { innings: score.innings, over: Math.floor(score.legalBalls / 6) };
}
export async function scoreOver(client, matchId, innings, over) {
  const result = (await client.query(`SELECT COALESCE(sum(runs+extras),0) AS runs,
    count(*) FILTER (WHERE legal) AS legal FROM balls WHERE match_id=$1 AND innings=$2 AND over_number=$3`,
  [matchId, innings, over])).rows[0];
  if (Number(result.legal) < 6) return;
  const actual = bucketFor(Number(result.runs));
  await client.query(`UPDATE predictions SET points=CASE WHEN bucket=$4 THEN 10
    WHEN abs(array_position(ARRAY['0-5','6-10','11+'],bucket)-array_position(ARRAY['0-5','6-10','11+'],$4))=1 THEN 3
    ELSE 0 END WHERE match_id=$1 AND innings=$2 AND over_number=$3 AND points IS NULL`,
  [matchId, innings, over, actual]);
}
export function installFeatures(app, pool, secret, realtime) {
  const auth = requireAuth(pool, secret);
  const fail = (status, message) => Object.assign(new Error(message), { status });
  app.post('/api/matches/:id/predictions', auth, async (req, res) => {
    const { innings, over, bucket } = req.body ?? {};
    if (!Number.isSafeInteger(innings) || innings < 1 || !Number.isSafeInteger(over) || over < 0 || over > 19 ||
      !['0-5','6-10','11+'].includes(bucket)) throw fail(400, 'Invalid prediction');
    const prediction = await transaction(pool, async c => {
      const match = (await c.query('SELECT * FROM matches WHERE id=$1 FOR UPDATE', [req.params.id])).rows[0];
      if (!match) throw fail(404, 'Match not found');
      const score = (await c.query('SELECT score FROM balls WHERE match_id=$1 ORDER BY seq DESC LIMIT 1', [match.id])).rows[0]?.score;
      const target = nextOver(score);
      if (score && target.innings === score.innings) {
        const currentStarted = (await c.query('SELECT 1 FROM balls WHERE match_id=$1 AND innings=$2 AND over_number=$3 LIMIT 1',
          [match.id, target.innings, target.over])).rowCount;
        if (currentStarted) target.over++;
        if (target.over >= 20) { target.innings++; target.over = 0; }
      }
      // An illegal first ball leaves legalBalls unchanged. Check the stored over as well.
      const started = (await c.query('SELECT 1 FROM balls WHERE match_id=$1 AND innings=$2 AND over_number=$3 LIMIT 1',
        [match.id, innings, over])).rowCount;
      if (innings !== target.innings || over !== target.over || started) throw fail(409, 'Prediction is locked or not for the next over');
      const row = await c.query(`INSERT INTO predictions(user_id,match_id,innings,over_number,bucket)
        VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING id`, [req.user.id, match.id, innings, over, bucket]);
      if (!row.rowCount) throw fail(409, 'Duplicate prediction');
      return { id: String(row.rows[0].id), innings, over, bucket };
    });
    res.status(201).json({ prediction });
  });
  app.get('/api/matches/:id/leaderboard', async (req, res) => {
    if (!(await pool.query('SELECT 1 FROM matches WHERE id=$1', [req.params.id])).rowCount) throw fail(404, 'Match not found');
    const rows = (await pool.query(`SELECT u.id,u.name,COALESCE(sum(p.points),0)::int AS points FROM predictions p
      JOIN users u ON u.id=p.user_id WHERE p.match_id=$1 AND p.points IS NOT NULL
      GROUP BY u.id,u.name ORDER BY points DESC,u.id LIMIT 100`, [req.params.id])).rows;
    res.json({ leaderboard: rows.map((r, i) => ({ rank: i + 1, userId: String(r.id), name: r.name, points: r.points })) });
  });
  app.post('/api/matches/:id/chat', auth, async (req, res) => {
    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    if (!text || text.length > 300) throw fail(400, 'Enter a message of up to 300 characters');
    if (!(await pool.query('SELECT 1 FROM matches WHERE id=$1', [req.params.id])).rowCount) throw fail(404, 'Match not found');
    if (!(await moderate(pool, text))) throw fail(422, 'Message could not be approved');
    const message = await transaction(pool, async c => {
      await c.query('SELECT pg_advisory_xact_lock($1::bigint)', [req.user.id]);
      const count = (await c.query("SELECT count(*)::int AS n FROM chat_messages WHERE user_id=$1 AND created_at > clock_timestamp()-interval '10 seconds'", [req.user.id])).rows[0].n;
      if (count >= 5) throw fail(429, 'Chat limit reached. Try again shortly.');
      const row = (await c.query('INSERT INTO chat_messages(user_id,match_id,text) VALUES($1,$2,$3) RETURNING id,created_at',
        [req.user.id, req.params.id, text])).rows[0];
      return { id: String(row.id), user: req.user.name, text, createdAt: row.created_at };
    });
    realtime.publishEvent(req.params.id, { type: 'chat', ...message });
    res.status(201).json({ message });
  });
  app.get('/api/matches/:id/chat', async (req, res) => {
    if (!(await pool.query('SELECT 1 FROM matches WHERE id=$1', [req.params.id])).rowCount) throw fail(404, 'Match not found');
    const rows = (await pool.query(`SELECT c.id,c.text,c.created_at,u.name FROM chat_messages c JOIN users u ON u.id=c.user_id
      WHERE c.match_id=$1 ORDER BY c.id DESC LIMIT 50`, [req.params.id])).rows;
    res.json({ messages: rows.reverse().map(r => ({ id: String(r.id), text: r.text, user: r.name, createdAt: r.created_at })) });
  });
  app.post('/api/matches/:id/ask', auth, async (req, res) => {
    const q = typeof req.body?.question === 'string' ? req.body.question.trim().toLowerCase() : '';
    if (!q || q.length > 200) throw fail(400, 'Enter a question of up to 200 characters');
    // Serialize requests per user for a database-backed rolling limit.
    await transaction(pool, async c => {
      await c.query('SELECT pg_advisory_xact_lock($1::bigint)', [String(-Number(req.user.id))]);
      await c.query('DELETE FROM ask_requests WHERE created_at < now()-interval \'1 day\'');
      const n = (await c.query("SELECT count(*)::int AS n FROM ask_requests WHERE user_id=$1 AND created_at>now()-interval '1 minute'", [req.user.id])).rows[0].n;
      if (n >= 10) throw fail(429, 'Question limit reached. Try again shortly.');
      await c.query('INSERT INTO ask_requests(user_id) VALUES($1)', [req.user.id]);
    });
    const match = (await pool.query('SELECT * FROM matches WHERE id=$1', [req.params.id])).rows[0];
    if (!match) throw fail(404, 'Match not found');
    const score = (await pool.query('SELECT score FROM balls WHERE match_id=$1 ORDER BY seq DESC LIMIT 1', [match.id])).rows[0]?.score;
    if (!score) return res.json({ answer: 'No deliveries have been recorded yet.' });
    if (/^(what is (the )?(current )?score|current score|score)\??$/.test(q))
      return res.json({ answer: `${score.team} are ${score.runs}/${score.wickets} after ${score.overs} overs.` });
    if (/^(how many wickets|wickets|how many wickets have fallen)\??$/.test(q))
      return res.json({ answer: `${score.wickets} wickets have fallen in innings ${score.innings}.` });
    if (/^(top scorer|who is the top scorer)\??$/.test(q)) {
      const row = (await pool.query(`SELECT batter,sum(runs)::int AS runs FROM balls WHERE match_id=$1 AND innings=$2
        GROUP BY batter ORDER BY runs DESC,batter LIMIT 1`, [match.id, score.innings])).rows[0];
      return res.json({ answer: row ? `${row.batter} leads with ${row.runs} runs in this innings.` : 'No scorer recorded.' });
    }
    throw fail(422, 'Supported questions are score, how many wickets, and top scorer.');
  });
}
