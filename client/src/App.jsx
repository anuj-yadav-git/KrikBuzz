import { useEffect, useRef, useState } from 'react';
import './App.css';
import MatchTools from './MatchTools';

async function request(path, options) {
  const response = await fetch(path, options);
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || 'Request failed');
  return body;
}
function ballLabel(ball) {
  if (ball.wicket) return 'W';
  if (ball.extraType === 'wide') return 'WD';
  if (ball.extraType === 'no_ball') return 'NB';
  if (ball.extraType) return `+${ball.extras}`;
  return String(ball.runs);
}
function useLiveMatch() {
  const [match, setMatch] = useState(null);
  const [balls, setBalls] = useState([]);
  const [status, setStatus] = useState('Connecting');
  const [error, setError] = useState('');
  const [chat, setChat] = useState([]);
  const cursor = useRef(0);
  useEffect(() => {
    let active = true, socket, retry, delay = 1000;
    function connect() {
      if (!active) return;
      const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
      socket = new WebSocket(`${protocol}//${location.host}/ws?matchId=demo&since=${cursor.current}`);
      socket.onopen = () => { if (active) { setStatus('Live'); setError(''); delay = 1000; } };
      socket.onmessage = event => {
        const ball = JSON.parse(event.data);
        if (ball.type === 'chat') { setChat(previous => [...previous, ball].slice(-50)); return; }
        if (ball.type === 'commentary') {
          setBalls(previous => previous.map(b => b.seq === ball.seq ? { ...b, ...ball } : b));
          return;
        }
        if (ball.type !== 'ball' || ball.seq <= cursor.current) return;
        if (ball.seq !== cursor.current + 1) { socket.close(); return; }
        cursor.current = ball.seq;
        localStorage.setItem('krikbuzz:demo:seq', String(ball.seq));
        setBalls(previous => [ball, ...previous].slice(0, 50));
        setMatch(previous => previous && ({ ...previous, score: ball.score, lastSeq: ball.seq }));
      };
      socket.onclose = () => {
        if (!active) return;
        setStatus('Reconnecting');
        retry = setTimeout(connect, delay);
        delay = Math.min(delay * 2, 15000);
      };
      socket.onerror = () => socket.close();
    }
    async function start() {
      try {
        const data = await request('/api/matches');
        const demo = data.matches.find(item => item.id === 'demo');
        if (!demo) throw new Error('Demo match unavailable');
        const saved = Number(localStorage.getItem('krikbuzz:demo:seq'));
        const initial = Number.isSafeInteger(saved) && saved > 0 && saved <= demo.lastSeq ? saved : demo.lastSeq;
        const history = await request(`/api/matches/demo/balls?since=${Math.max(0, initial - 50)}`);
        if (!active) return;
        const seed = history.balls.filter(b => b.seq <= initial);
        cursor.current = initial;
        localStorage.setItem('krikbuzz:demo:seq', String(initial));
        setBalls(seed.reverse());
        setMatch({ ...demo, score: seed[0]?.score ?? demo.score });
        connect();
      } catch (err) {
        if (!active) return;
        setError(err.message);
        setStatus('Reconnecting');
        retry = setTimeout(start, delay);
        delay = Math.min(delay * 2, 15000);
      }
    }
    void start();
    return () => { active = false; clearTimeout(retry); if (socket) socket.close(); };
  }, []);
  return { match, balls, status, error, chat };
}

function Auth({ user, onUser }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef(null);
  function close() {
    setOpen(false);
    requestAnimationFrame(() => trigger.current?.focus());
  }
  function dialogKeys(event) {
    if (event.key === 'Escape') { close(); return; }
    if (event.key !== 'Tab') return;
    const controls = [...event.currentTarget.querySelectorAll('button:not(:disabled), input:not(:disabled)')];
    const first = controls[0], last = controls[controls.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
  }
  const [mode, setMode] = useState('login');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event) {
    event.preventDefault();
    setBusy(true); setError('');
    const data = Object.fromEntries(new FormData(event.currentTarget));
    try {
      const result = await request(`/api/auth/${mode}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
      });
      localStorage.setItem('krikbuzz:session', JSON.stringify(result));
      onUser(result.user); close();
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  if (user) return <div className="account"><span>{user.name}</span><button onClick={() => {
    localStorage.removeItem('krikbuzz:session'); onUser(null);
  }}>Sign out</button></div>;
  return <>
    <button ref={trigger} className="outline" onClick={() => setOpen(true)}>Sign in</button>
    {open && <div className="overlay" onClick={close}>
      <section className="dialog" role="dialog" aria-modal="true" aria-labelledby="auth-title"
        onClick={event => event.stopPropagation()} onKeyDown={dialogKeys}>
        <button className="close" aria-label="Close" onClick={close}>×</button>
        <h2 id="auth-title">{mode === 'login' ? 'Sign in' : 'Create an account'}</h2>
        <form onSubmit={submit}>
          {mode === 'signup' && <label>Name<input name="name" required maxLength={80} autoFocus /></label>}
          <label>Email<input name="email" type="email" required autoFocus={mode === 'login'} /></label>
          <label>Password<input name="password" type="password" required minLength={8} /></label>
          {error && <p role="alert">{error}</p>}
          <button className="primary" disabled={busy}>{busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Sign up'}</button>
        </form>
        <button className="text-button" onClick={() => { setMode(mode === 'login' ? 'signup' : 'login'); setError(''); }}>
          {mode === 'login' ? 'Create an account' : 'Already have an account? Sign in'}
        </button>
      </section>
    </div>}
  </>;
}

export default function App() {
  const { match, balls, status, error, chat } = useLiveMatch();
  const [user, setUser] = useState(() => {
    try { return JSON.parse(localStorage.getItem('krikbuzz:session'))?.user ?? null; }
    catch { return null; }
  });
  const score = match?.score;
  return <div className="shell">
    <header className="topbar">
      <a className="brand" href="/" aria-label="KrikBuzz home"><span className="brand-icon" aria-hidden="true"><i/><i/><i/></span>Krik<span>Buzz</span></a>
      <Auth user={user} onUser={setUser} />
    </header>
    <main>
      <div className="eyebrow"><span className="line"/> MATCH CENTRE</div>
      <h1>Live cricket</h1>
      <section className="scorecard" aria-label="Live scoreboard">
        <div className="pitch" aria-hidden="true"><div/><div/><div/></div>
        <div className="score-content">
          <div className="score-top"><span className="live-pill"><i/> LIVE SIMULATION</span><span>DEMO MATCH</span></div>
          <h2>{match ? `${match.homeTeam} vs ${match.awayTeam}` : 'Loading match…'}</h2>
          <div className="score">{score ? `${score.runs}/${score.wickets}` : '—'}</div>
          <p>{score ? `${score.team} · Innings ${score.innings} · ${score.overs} overs` : 'Waiting for the first delivery'}</p>
          <div className="metrics"><span>RUN RATE <strong>{score?.runRate?.toFixed(2) ?? '0.00'}</strong></span>
            <span>LEGAL BALLS <strong>{score?.legalBalls ?? 0}</strong></span></div>
        </div>
      </section>
      <section className="feed">
        <div className="feed-heading"><div><div className="eyebrow"><span className="line"/> BALL BY BALL</div><h2>Recent deliveries</h2></div>
          <span className={`connection ${status === 'Live' ? 'connected' : ''}`} role="status"><i/>{status}</span></div>
        {error && <p role="alert">{error}</p>}
        {balls.length ? <ol className="ball-list">{balls.map(ball => <li key={ball.seq}>
          <span className={`ball-mark ${ball.wicket ? 'wicket' : ball.runs >= 4 ? 'boundary' : ''}`}>{ballLabel(ball)}</span>
          <div><strong>{ball.commentary}</strong><small>Innings {ball.innings} · Over {ball.over + 1} · #{ball.seq}</small></div>
        </li>)}</ol> : <p className="empty">Deliveries will appear here as the match begins.</p>}
      </section>
      <MatchTools match={match} balls={balls} chat={chat} user={user} />
    </main>
  </div>;
}
