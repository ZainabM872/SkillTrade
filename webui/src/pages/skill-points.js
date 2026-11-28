import React, { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import NavBar from '../components/NavBar';
import { useAccountSummary } from '../hooks/AccountSummary';
import '../styles/skill-points.css';

async function readPoints(path, options) {
  const response = await fetch(path, { credentials: 'same-origin', ...options });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Could not load your points.');
  return data;
}
function sessionStatus(session) {
  if (session.settled) return 'Completed';
  if (session.status === 'disputed') return 'Under review';
  if (session.completion_blocked) return 'Action needed';
  if (session.your_confirmation) return 'Waiting for partner';
  return session.can_confirm ? 'Ready to confirm' : 'Upcoming';
}
function sessionPoints(session) {
  const teaching = session.your_role === 'teacher';
  let amount = Number(session.point_cost);
  if (session.booking_kind === 'community' || (session.booking_kind === 'swap' && !teaching)) amount = 0;
  else if (session.booking_kind === 'points' && !teaching) amount = Number(session.redemption_cost);
  const action = teaching ? (session.settled ? 'earned' : 'earn') : (session.settled ? 'paid' : 'pay');
  return `You ${action} ${amount} points`;
}
// Group only reciprocal lesson IDs, so separate swaps never get mixed together.
function groupSessions(sessions) {
  const groups = [], seen = new Set();
  for (const session of sessions) {
    if (seen.has(String(session.session_id))) continue;
    const group = [session];
    if (session.booking_kind === 'swap') {
      const partner = sessions.find(other => other.booking_kind === 'swap'
        && String(other.session_id) === String(session.partner_session_id)
        && String(other.partner_session_id) === String(session.session_id));
      if (partner) group.push(partner);
      group.sort((a, b) => (a.your_role === 'teacher' ? 0 : 1) - (b.your_role === 'teacher' ? 0 : 1));
    }
    group.forEach(lesson => seen.add(String(lesson.session_id)));
    groups.push(group);
  }
  return groups;
}
function formatDate(value) {
  return new Date(value).toLocaleString(undefined, {
    month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit',
  });
}
export default function SkillPoints({ sessionId = '' }) {
  const { refresh } = useAccountSummary();
  const [account, setAccount] = useState(null);
  const [transactions, setTransactions] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const load = useCallback(async () => {
    const [points, sessionData] = await Promise.all([readPoints('/api/points'), readPoints('/api/point-sessions')]);
    const selected = sessionId ? sessionData.sessions.filter(item => String(item.session_id) === sessionId) : sessionData.sessions;
    if (sessionId && !selected.length) throw new Error('Session not found for your account.');
    setAccount(points.account); setTransactions(points.transactions); setSessions(sessionData.sessions);
  }, [sessionId]);
  useEffect(() => {
    load().catch(problem => setError(problem.message)).finally(() => setLoading(false));
  }, [load]);
  async function confirm(session) {
    if (saving || !window.confirm(`Confirm that this session has ended and both you and ${session.partner} attended? ${session.booking_kind === 'community' ? 'No points are earned or spent for this free community session.' : 'Points move only after both participants confirm.'}`)) return;
    setSaving(true); setError(''); setMessage('');
    try {
      const data = await readPoints(`/api/point-sessions/${session.session_id}/confirm`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-SkillTrade-Request': '1' }, body: JSON.stringify({ confirmed: true }),
      });
      setMessage(data.settled ? data.message : `Confirmation saved. Waiting for ${session.partner}.`); await load(); await refresh();
    } catch (problem) { setError(problem.message); }
    finally { setSaving(false); }
  }
  function refreshStatus() {
    setError('');
    load().then(refresh).catch(problem => setError(problem.message));
  }
  const sessionGroups = groupSessions(sessions).filter(group => !sessionId || group.some(lesson => String(lesson.session_id) === sessionId));
  function renderLesson(session, inSwap = false) {
    const status = sessionStatus(session);
    return <article className="points-session" key={session.session_id}>
      <div className="points-session-info">
        <p className="points-session-kind">{inSwap ? (session.your_role === 'teacher' ? 'You teach' : 'You learn') : ({ community: 'Free community session', points: 'Points lesson' })[session.booking_kind] || 'Session'}</p>
        {inSwap ? <h4>{session.skill}</h4> : <h3>{session.skill}</h3>}
        {!inSwap && <p>{session.your_role === 'teacher' ? 'Teaching' : 'Learning'} with {session.partner}</p>}
        <p className="points-session-date">{formatDate(session.start_time)}</p>
      </div>
      <div className="points-actions">
        {status !== 'Ready to confirm' && <span className={`points-status ${session.settled ? 'points-status-complete' : ''}`}>{status}</span>}
        {!inSwap && <p className="points-session-impact">{sessionPoints(session)}</p>}
        {session.status === 'disputed' ? <p className="points-action-note">Your attendance report is being reviewed.</p> : !session.settled && <>
          {session.completion_blocked && <p className="points-action-note">The linked swap lesson must be accepted and any attendance review resolved first.</p>}
          <button disabled={saving || !session.can_confirm || session.completion_blocked} onClick={() => session.your_confirmation ? refreshStatus() : confirm(session)}>{session.your_confirmation ? 'Check status' : 'Confirm session'}</button>
        </>}
        <div className="points-session-links"><Link to={`/arrived?sessionId=${session.session_id}`}>Attendance details</Link>
          {session.status === 'completed' && <Link to={`/rate-session?sessionId=${session.session_id}`} state={{ ratingReturnPath: '/skill-points' }}>Rate your session</Link>}
        </div>
      </div>
    </article>;
  }
  return <div className="points-page"><NavBar /><main className="points-main">
    <header className="points-header">
      <p className="points-eyebrow">YOUR LEARNING EXCHANGE</p>
      <h1>{sessionId ? 'Your session' : 'Your skill points'}</h1>
      <p>Earn by teaching. Learn with your points.</p>
      <Link to="/skill-points-faq">How points work <span aria-hidden="true">↗</span></Link>
    </header>
    {error && <p role="alert" className="points-error">{error} <Link to="/login">Log in</Link></p>}
    {message && <p role="status" className="points-message">{message}</p>}
    {loading ? <p role="status">Loading points…</p> : account && <>
      <section className="points-balance" aria-label="Your balance">
        <div className="points-available"><span>Available to use</span><strong>{Number(account.available_points ?? account.point_balance)} points</strong><p>{account.name}</p></div>
        <dl className="points-balance-details">
          <div><dt>Reserved</dt><dd>{Number(account.reserved_points || 0)} <span>points</span></dd></div>
          <div><dt>Total balance</dt><dd>{Number(account.point_balance)} <span>points</span></dd></div>
        </dl>
        {Number(account.reserved_points) > 0 && <p className="points-reservation-note">Reserved points are set aside for your booked lessons.</p>}
      </section>
      <section className="points-section" aria-labelledby="points-sessions-title">
        <div className="points-title"><div><h2 id="points-sessions-title">Session activity</h2><p>Confirm attendance after your lesson. Points change only after you both confirm.</p></div><button className="points-secondary-button" disabled={saving} onClick={refreshStatus}>Refresh status</button></div>
        <div className="points-session-list">{sessionGroups.length ? sessionGroups.map(group => {
          const first = group[0];
          if (first.booking_kind !== 'swap') return renderLesson(first);
          const teaching = group.find(lesson => lesson.your_role === 'teacher');
          const visibleLessons = sessionId ? group.filter(lesson => String(lesson.session_id) === sessionId) : group;
          return <section className="points-swap" key={`swap-${first.session_id}`} aria-label={`Skill swap with ${first.partner}`}>
            <header className="points-swap-header"><h3>Skill swap with {first.partner}</h3><p>You teach one lesson and learn one.</p></header>
            {visibleLessons.map(lesson => renderLesson(lesson, true))}
            {(group.length === 1 || sessionId) && visibleLessons[0].partner_session_id && <Link className="points-swap-other" to={`/sessions/${visibleLessons[0].partner_session_id}`}>View your {visibleLessons[0].your_role === 'teacher' ? 'learning' : 'teaching'} lesson</Link>}
            {teaching && <footer className="points-swap-summary"><span>Your swap reward</span><strong>{sessionPoints(teaching)}</strong></footer>}
          </section>;
        }) : <div className="points-empty"><h3>Your sessions will appear here</h3><p>Once a booking is confirmed, you can follow its progress here.</p><Link to="/explore">Explore skills</Link></div>}</div>
      </section>
      <section className="points-section" aria-labelledby="points-history-title"><div className="points-title"><div><h2 id="points-history-title">Points history</h2><p>Your credits, rewards, and lesson payments.</p></div></div>{transactions.length ? <div className="points-history">{transactions.map(item => <article key={item.transaction_id}><div><h3>{item.description}</h3><p>{formatDate(item.created_at)} · {({reward:'Teaching reward',redemption:'Lesson payment',session:'Session payment',grant:'Account credit',reversal:'Point reversal'})[item.type] || item.type}</p></div><strong className={item.direction === 'earned' ? 'points-earned' : ''}>{item.direction === 'earned' ? '+' : '−'}{Number(item.amount)}</strong></article>)}</div> : <p className="points-empty-history">Your points activity will appear here.</p>}</section>
    </>}
  </main></div>;
}
