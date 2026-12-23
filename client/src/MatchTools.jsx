import { useEffect, useMemo, useState } from 'react';

async function api(path, body) {
  const session = JSON.parse(localStorage.getItem('krikbuzz:session') || 'null');
  const response = await fetch('/api/matches/demo/' + path, body === undefined ? {} : {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (session?.token || '') },
    body: JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(response.status === 401 ? 'Session expired. Sign out and sign in again.' : data.error);
  return data;
}
function targetOver(score, last) {
  if (!score) return { innings: 1, over: 0 };
  if (score.legalBalls >= 120 || score.wickets >= 10) return { innings: score.innings + 1, over: 0 };
  let over = Math.floor(score.legalBalls / 6);
  if (last?.innings === score.innings && last.over === over) over++;
  return over >= 20 ? { innings: score.innings + 1, over: 0 } : { innings: score.innings, over };
}
export default function MatchTools({ match, balls, chat, user }) {
  const [bucket, setBucket] = useState('0-5');
  const [message, setMessage] = useState('');
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [notice, setNotice] = useState({});
  const [messages, setMessages] = useState([]);
  const [leaders, setLeaders] = useState([]);
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState('');
  const target = useMemo(() => targetOver(match?.score, balls[0]), [match?.score, balls]);
  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const [c, l] = await Promise.all([api('chat'), api('leaderboard')]);
        if (active) { setMessages(old => mergeMessages(c.messages, old)); setLeaders(l.leaderboard); setLoadError(''); }
      } catch (e) { if (active) setLoadError(e.message); }
    }
    void load();
    const timer = setInterval(load, 15000);
    return () => { active = false; clearInterval(timer); };
  }, []);
  const visibleMessages = mergeMessages(messages, chat);
  async function submit(kind, path, data, success) {
    setBusy(kind); setNotice(old => ({ ...old, [kind]: '' }));
    try {
      const result = await api(path, data);
      success(result);
    } catch (e) { setNotice(old => ({ ...old, [kind]: e.message })); }
    finally { setBusy(''); }
  }
  const disabled = !user || !!busy;
  const alert = kind => notice[kind] && <p role="alert">{notice[kind]}</p>;
  return <section className="tools" aria-label="Match participation">
    <div className="tools-heading"><div className="eyebrow"><span className="line"/> FAN ZONE</div><h2>Join the match</h2></div>
    {!user && <p className="muted">Sign in to predict, chat and ask questions.</p>}
    {loadError && <p role="alert">{loadError}</p>}
    <div className="tool-grid">
      <article className="tool-card">
        <h3>Over prediction</h3><p className="muted">Innings {target.innings} · Over {target.over + 1}</p>
        <form onSubmit={e => { e.preventDefault(); void submit('predict', 'predictions', { ...target, bucket },
          () => setNotice(old => ({ ...old, predict: 'Prediction saved.' }))); }}>
          <label>Expected total<select value={bucket} onChange={e => setBucket(e.target.value)}>
            {['0-5','6-10','11+'].map(b => <option key={b} value={b}>{b} runs</option>)}
          </select></label><button className="primary" disabled={disabled}>Submit prediction</button>
        </form>{alert('predict')}
      </article>
      <article className="tool-card">
        <h3>Leaderboard</h3>
        {leaders.length ? <ol>{leaders.map(l => <li key={l.userId}>{l.name} · {l.points} pts</li>)}</ol>
          : <p className="muted">Scores appear after a predicted over finishes.</p>}
      </article>
      <article className="tool-card">
        <h3>Match chat</h3>
        <ul className="chat-list" aria-label="Recent chat">
          {visibleMessages.map(m => <li key={m.id}><strong>{m.user}</strong> {m.text}</li>)}
        </ul>
        {!visibleMessages.length && <p className="muted">No messages yet.</p>}
        <form onSubmit={e => { e.preventDefault(); void submit('chat', 'chat', { text: message }, r => {
          setMessages(old => mergeMessages(old, [r.message])); setMessage('');
        }); }}>
          <label>Message<input value={message} maxLength={300} required onChange={e => setMessage(e.target.value)} /></label>
          <button className="primary" disabled={disabled}>Send</button>
        </form>{alert('chat')}
      </article>
      <article className="tool-card">
        <h3>Ask the match</h3><p className="muted">Ask about the score, wickets or top scorer.</p>
        <form onSubmit={e => { e.preventDefault(); setAnswer(''); void submit('ask', 'ask', { question }, r => setAnswer(r.answer)); }}>
          <label>Question<input value={question} maxLength={200} required onChange={e => setQuestion(e.target.value)} /></label>
          <button className="primary" disabled={disabled}>Ask</button>
        </form>{alert('ask')}{answer && <p role="status">{answer}</p>}
      </article>
    </div>
  </section>;
}
function mergeMessages(a, b) {
  return [...new Map([...a, ...b].map(m => [m.id, m])).values()]
    .sort((x, y) => Number(x.id) - Number(y.id)).slice(-50);
}
