import { transaction } from './db.js';
import { scoreOver } from './features.js';
import { templateLine } from './groq.js';

export function calculateScore({ innings, team, runs, wickets, legalBalls }) {
  runs = Number(runs);
  wickets = Number(wickets);
  legalBalls = Number(legalBalls);
  return {
    innings, team, runs, wickets, legalBalls,
    overs: `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`,
    runRate: legalBalls ? Number((runs * 6 / legalBalls).toFixed(2)) : 0,
  };
}

const batters = ['Arjun Rao', 'Dev Mehta', 'Kabir Shah', 'Rohan Sen', 'Vikram Das', 'Neel Patel'];
const bowlers = ['Aman Khan', 'Ishaan Roy', 'Ravi Kumar', 'Sameer Gill'];

export function deliveryFor(seq) {
  // A repeatable mix makes the simulator easy to test and reproduce.
  const pattern = [
    { runs: 0 }, { runs: 1 }, { runs: 4 }, { runs: 2 }, { runs: 0, extras: 1, extraType: 'wide' },
    { runs: 1 }, { runs: 6 }, { runs: 0, wicket: true }, { runs: 0, extras: 1, extraType: 'no_ball' },
    { runs: 3 }, { runs: 1 }, { runs: 0, extras: 1, extraType: 'bye' },
  ];
  const event = pattern[(seq - 1) % pattern.length];
  return { runs: event.runs, extras: event.extras ?? 0, extraType: event.extraType ?? null,
    wicket: event.wicket ?? false, legal: !['wide', 'no_ball'].includes(event.extraType) };
}

export function factualLine(ball) {
  if (ball.wicket) return 'Wicket falls.';
  if (ball.extraType) return `${ball.extraType.replace('_', '-')} adds ${ball.extras} run${ball.extras === 1 ? '' : 's'}.`;
  return ball.runs === 0 ? 'Dot ball.' : `${ball.runs} run${ball.runs === 1 ? '' : 's'} scored.`;
}

export function serializeBall(row) {
  return {
    id: String(row.id), matchId: row.match_id, seq: Number(row.seq), innings: row.innings,
    over: row.over_number, batter: row.batter, bowler: row.bowler, runs: row.runs,
    extras: row.extras, extraType: row.extra_type, wicket: row.wicket, legal: row.legal,
    commentary: row.commentary, commentarySource: row.commentary_source,
    score: row.score, createdAt: row.created_at,
  };
}

export async function produceBall(pool, matchId = 'demo', force = false) {
  const ball = await transaction(pool, async client => {
    const match = (await client.query(
      `SELECT *, (last_ball_at IS NULL OR last_ball_at <= clock_timestamp() - interval '2.9 seconds') AS due
       FROM matches WHERE id=$1 FOR UPDATE`, [matchId])).rows[0];
    if (!match || (!force && !match.due)) return null;
    const last = (await client.query(
      'SELECT innings, score FROM balls WHERE match_id=$1 ORDER BY seq DESC LIMIT 1', [matchId])).rows[0];
    let innings = last?.innings ?? 1;
    let legalBalls = last?.score?.legalBalls ?? 0;
    if (legalBalls >= 120 || (last?.score?.wickets ?? 0) >= 10) { innings++; legalBalls = 0; }
    const team = innings % 2 ? match.home_team : match.away_team;
    await client.query('INSERT INTO innings(match_id,number,batting_team) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING',
      [matchId, innings, team]);
    const seq = Number(match.last_seq) + 1;
    const event = deliveryFor(seq);
    const template = templateLine(event);
    const over = Math.floor(legalBalls / 6);
    const batter = batters[(last?.innings === innings ? (last.score?.wickets ?? 0) : 0) % batters.length];
    const bowler = bowlers[over % bowlers.length];
    const inserted = (await client.query(
      `INSERT INTO balls(match_id,innings,over_number,seq,batter,bowler,runs,extras,extra_type,wicket,legal,commentary,commentary_source)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *`,
      [matchId, innings, over, seq, batter, bowler, event.runs, event.extras, event.extraType,
        event.wicket, event.legal, template ?? factualLine(event), template ? 'template' : 'factual'])).rows[0];
    const totals = (await client.query(
      `SELECT COALESCE(sum(runs+extras),0) AS runs, count(*) FILTER (WHERE wicket) AS wickets,
       count(*) FILTER (WHERE legal) AS legal_balls FROM balls WHERE match_id=$1 AND innings=$2`,
      [matchId, innings])).rows[0];
    const score = calculateScore({ innings, team, runs: totals.runs, wickets: totals.wickets, legalBalls: totals.legal_balls });
    await client.query('UPDATE balls SET score=$1 WHERE id=$2', [JSON.stringify(score), inserted.id]);
    if (score.legalBalls % 6 === 0 && event.legal) await scoreOver(client, matchId, innings, over);
    await client.query('INSERT INTO commentary_jobs(ball_id) VALUES ($1)', [inserted.id]);
    await client.query('UPDATE matches SET last_seq=$2,last_ball_at=clock_timestamp() WHERE id=$1', [matchId, seq]);
    return serializeBall({ ...inserted, score });
  });
  // Timestamp immediately after COMMIT resolves for live latency measurements.
  return ball ? { ...ball, committedAt: Date.now() } : null;
}
