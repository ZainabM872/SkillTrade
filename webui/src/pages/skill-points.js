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
    setAccount(points.account); setTransactions(points.transactions); setSessions(selected);
  }, [sessionId]);
  useEffect(() => {
    load().catch(problem => setError(problem.message)).finally(() => setLoading(false));
  }, [load]);
  async function confirm(session) {
    if (saving || !window.confirm(`Confirm that you and ${session.partner} both attended and finished ${session.skill}? ${session.booking_kind === 'community' ? 'No points are earned or spent for this free community session.' : 'Points move only after both participants confirm.'}`)) return;
    setSaving(true); setError(''); setMessage('');
    try {
      const data = await readPoints(`/api/point-sessions/${session.session_id}/confirm`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-SkillTrade-Request': '1' }, body: JSON.stringify({ confirmed: true }),
      });
      setMessage(data.message); await load(); await refresh();
    } catch (problem) { setError(problem.message); }
    finally { setSaving(false); }
  }
  return <div className="points-page"><NavBar /><main className="points-main">
    <p className="points-eyebrow">YOUR LEARNING EXCHANGE</p><h1>{sessionId ? 'Complete your session' : 'Your skill points'}</h1>
    <p>Earn by teaching. Use your points to learn. <Link to="/skill-points-faq">How points work</Link></p>
    {error && <p role="alert" className="points-error">{error} <Link to="/login">Log in</Link></p>}
    {message && <p role="status" className="points-message">{message}</p>}
    {loading ? <p role="status">Loading points…</p> : account && <>
      <section className="points-balance"><span>Available balance</span><strong>{Number(account.available_points ?? account.point_balance)} points</strong><p>{account.name}</p>{Number(account.reserved_points)>0 && <p>{Number(account.reserved_points)} points reserved for pending learning-only sessions · {Number(account.point_balance)} total</p>}</section>
      <section className="points-section"><div className="points-title"><h2>Session completion</h2><button disabled={saving} onClick={() => { setError(''); load().then(refresh).catch(problem => setError(problem.message)); }}>Refresh status</button></div>
        <p>After the scheduled end, both people confirm attendance. A new swap spends no points. New learning-only sessions cost 30 points per hour and spend their reserved cost. Standard teaching earns 15 points per hour. Free community sessions earn and spend no points. Existing bookings keep their agreed terms. Rating a session does not charge points.</p>
        {sessions.length ? sessions.map(session => <article className="points-session" key={session.session_id}>
          <div><h3>{session.skill}</h3><p>With {session.partner} · You are the {session.your_role}</p><p>{new Date(session.start_time).toLocaleString()} · {session.booking_kind === 'community' ? 'Free community session · No points earned or spent' : session.booking_kind === 'swap' ? 'Skill swap · No points spent' : session.booking_kind === 'points' ? `${Number(session.redemption_cost)} points to learn` : `${Number(session.point_cost)} points (original terms)`}</p>{session.partner_session_id && <Link to={`/sessions/${session.partner_session_id}`}>View linked return lesson</Link>}</div>
          <div className="points-actions">{session.settled ? <span>{session.booking_kind === 'community' ? 'Completed · No points earned or spent' : session.booking_kind && session.booking_kind !== 'legacy' ? (session.your_role === 'teacher' ? 'Teaching reward received' : session.booking_kind === 'swap' ? 'Lesson completed · No points spent' : 'Learning points spent') : 'Points transferred'}</span> : session.status === 'disputed' ? <span>Attendance report under review. No points have moved.</span> : <>
            <span>{session.completion_blocked ? 'The linked swap lesson must be accepted or its attendance review resolved first.' : session.your_confirmation ? 'Your confirmation saved. Waiting for the other person.' : session.can_confirm ? 'Ready for confirmation' : 'Available after the scheduled end'}</span>
            <button disabled={saving || !session.can_confirm || session.completion_blocked} onClick={() => confirm(session)}>{session.your_confirmation ? 'Check completion again' : 'Confirm attendance & finish'}</button>
          </>}
          <Link to={`/arrived?sessionId=${session.session_id}`}>Attendance details</Link>
          {session.status === 'completed' && <Link to={`/rate-session?sessionId=${session.session_id}`} state={{ ratingReturnPath: '/skill-points' }}>Rate your session</Link>}
          </div>
        </article>) : <p>No confirmed or completed sessions are saved for this account yet.</p>}
      </section>
      <section className="points-section"><h2>Point history</h2>{transactions.length ? <div className="points-history">{transactions.map(item => <article key={item.transaction_id}><div><h3>{item.description}</h3><p>{new Date(item.created_at).toLocaleString()} · {({reward:'Teaching reward',redemption:'Learning-only lesson',session:'Original session payment',grant:'Account credit',reversal:'Point reversal'})[item.type] || item.type}</p></div><strong className={item.direction === 'earned' ? 'points-earned' : ''}>{item.direction === 'earned' ? '+' : '−'}{Number(item.amount)}</strong></article>)}</div> : <p>No point transfers yet.</p>}</section>
    </>}
  </main></div>;
}
