const { settleExchange, availablePoints } = require('../exchanges/helpers');
// Balances come from the ledger trigger, never from values supplied by the browser.
function createPointRoutes({ pool, authenticate, isProtectedWrite }) {
  function send(res, status, data) {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(data));
  }
  function fail(status, message) { throw Object.assign(new Error(message), { status }); }
  const validId = id => typeof id === 'string' && /^[1-9]\d{0,18}$/.test(id) && BigInt(id) <= 9223372036854775807n;
  return async function handlePointRequest(req, res, pathname) {
    const complete = /^\/api\/point-sessions\/([^/]+)\/confirm$/.exec(pathname);
    if (!['/api/points', '/api/point-sessions'].includes(pathname) && !complete) return false;
    const method = complete ? 'POST' : 'GET';
    if (req.method !== method) { res.setHeader('Allow', method); send(res, 405, { error: `Use ${method} for this action.` }); return true; }
    let client;
    let transaction = false;
    try {
      const user = await authenticate(req);
      if (!user || !validId(user.userId)) fail(401, 'Please log in to view your points.');
      if (complete && (!validId(complete[1]) || !isProtectedWrite(req))) fail(403, 'Submit a valid session confirmation from SkillTrade.');
      client = await pool.connect();
      let data;
      if (pathname === '/api/points') {
        await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY'); transaction = true;
        const result = await client.query(`SELECT u.user_id, u.name, u.role, u.point_balance,
          skilltrade.reserved_points(u.user_id) AS reserved_points,
          u.point_balance-skilltrade.reserved_points(u.user_id) AS available_points,
          (SELECT count(*)::int FROM skilltrade.sessions x WHERE x.teacher_id=u.user_id AND x.status='completed') AS sessions_taught,
          (SELECT count(*)::int FROM skilltrade.sessions x WHERE x.learner_id=u.user_id AND x.status='completed') AS sessions_learned,
          r.average_rating, (SELECT count(*)::int FROM skilltrade.reviews v WHERE v.reviewee_id=u.user_id AND v.status='visible') AS review_count,
          reliability.reliability, reliability.attended, reliability.no_shows FROM skilltrade.users u
          LEFT JOIN skilltrade.average_user_ratings r ON r.user_id=u.user_id
          LEFT JOIN skilltrade.user_reliability reliability ON reliability.user_id=u.user_id
          WHERE u.user_id=$1 AND u.account_status='active'`, [user.userId]);
        if (!result.rows.length) fail(403, 'An active account is required.');
        const history = await client.query(`SELECT p.transaction_id, p.session_id, p.amount, p.type, p.created_at,
          CASE WHEN p.to_user_id=$1 THEN 'earned' ELSE 'spent' END AS direction,
          coalesce(l.title, CASE WHEN p.type='grant' AND p.idempotency_key LIKE 'welcome-%' THEN 'Welcome points' WHEN p.type='grant' THEN 'Account credit' ELSE 'Point adjustment' END) AS description
          FROM skilltrade.point_transactions p LEFT JOIN skilltrade.sessions s ON s.session_id=p.session_id
          LEFT JOIN skilltrade.skill_listings l ON l.listing_id=s.listing_id
          WHERE p.from_user_id=$1 OR p.to_user_id=$1 ORDER BY p.transaction_id DESC LIMIT 100`, [user.userId]);
        data = { account: result.rows[0], transactions: history.rows };
      } else if (pathname === '/api/point-sessions') {
        const sessions = await client.query(`SELECT s.session_id, s.status, s.start_time, s.end_time, s.point_cost,
          coalesce(exchange.kind,'legacy') AS booking_kind, exchange.partner_session_id, exchange.redemption_cost,
          coalesce(exchange.kind='swap' AND linked.status NOT IN ('confirmed','completed'),false) AS completion_blocked,
          s.end_time <= now() AS can_confirm, l.title AS skill, partner.name AS partner,
          CASE WHEN s.teacher_id=$1 THEN 'teacher' ELSE 'learner' END AS your_role,
          EXISTS(SELECT 1 FROM skilltrade.attendance a WHERE a.session_id=s.session_id AND a.confirmed_by=$1 AND a.status='attended') AS your_confirmation,
          (coalesce(exchange.kind='community' AND s.status='completed',false) OR EXISTS(SELECT 1 FROM skilltrade.point_transactions p WHERE p.session_id=s.session_id AND p.type IN ('session','reward'))) AS settled
          FROM skilltrade.sessions s LEFT JOIN skilltrade.session_exchanges exchange USING(session_id) LEFT JOIN skilltrade.sessions linked ON linked.session_id=exchange.partner_session_id JOIN skilltrade.skill_listings l ON l.listing_id=s.listing_id
          JOIN skilltrade.users partner ON partner.user_id=CASE WHEN s.teacher_id=$1 THEN s.learner_id ELSE s.teacher_id END
          WHERE (s.teacher_id=$1 OR s.learner_id=$1) AND s.status IN ('confirmed','completed','disputed')
          ORDER BY s.start_time DESC LIMIT 100`, [user.userId]);
        data = { sessions: sessions.rows };
      } else {
        // The body may contain only an explicit confirmation, not price, account IDs, or status.
        let raw = ''; let bytes = 0;
        for await (const chunk of req) { bytes += Buffer.byteLength(chunk); if (bytes > 1000) fail(413, 'Request is too large.'); raw += chunk; }
        let body; try { body = JSON.parse(raw); } catch { fail(400, 'Confirm that the session finished.'); }
        if (!body || body.confirmed !== true || Object.keys(body).some(key => key !== 'confirmed')) fail(400, 'Confirm completion without supplying account or payment details.');
        await client.query('BEGIN'); transaction = true;
        const id = complete[1];
        const initial = await client.query(`SELECT teacher_id, learner_id FROM skilltrade.sessions
          WHERE session_id=$1 AND (teacher_id=$2 OR learner_id=$2)`, [id, user.userId]);
        if (!initial.rows.length) fail(404, 'Session not found for your account.');
        const participants = initial.rows[0];
        // Lock both balances in a consistent order before locking the session (same as the ledger trigger).
        const accounts = await client.query(`SELECT user_id, account_status, point_balance FROM skilltrade.users
          WHERE user_id IN ($1,$2) ORDER BY user_id FOR UPDATE`, [participants.teacher_id, participants.learner_id]);
        if (accounts.rows.length !== 2 || accounts.rows.some(account => account.account_status !== 'active')) fail(409, 'Both participants need active accounts.');
        const result = await client.query('SELECT *, end_time <= now() AS has_ended FROM skilltrade.sessions WHERE session_id=$1 FOR UPDATE', [id]);
        const session = result.rows[0];
        if (String(session.teacher_id) !== String(participants.teacher_id) || String(session.learner_id) !== String(participants.learner_id)) fail(409, 'Session details changed. Please refresh.');
        if (!['confirmed', 'completed'].includes(session.status)) fail(409, 'Only confirmed or completed sessions can be settled.');
        const payment = await client.query("SELECT transaction_id FROM skilltrade.point_transactions WHERE session_id=$1 AND type IN ('session','reward')", [id]);
        const savedExchange=(await client.query('SELECT kind FROM skilltrade.session_exchanges WHERE session_id=$1',[id])).rows[0];
        if (payment.rows.length || (savedExchange?.kind==='community' && session.status==='completed')) {
          data = { settled: true, message: savedExchange?.kind==='community' ? 'This free community session is already complete. No points were earned or spent.' : 'This session was already settled. No additional points were transferred.' };
        } else {
          const linked = (await client.query(`SELECT partner.status FROM skilltrade.session_exchanges e
            JOIN skilltrade.sessions partner ON partner.session_id=e.partner_session_id WHERE e.session_id=$1 AND e.kind='swap'`,[id])).rows[0];
          if(linked && !['confirmed','completed'].includes(linked.status)) fail(409,'The linked swap lesson must be accepted and free of attendance disputes before completion.');
          if (!session.has_ended) fail(409, 'Wait until the scheduled session has ended before confirming.');
          const attendance = await client.query('SELECT * FROM skilltrade.attendance WHERE session_id=$1 FOR UPDATE', [id]);
          if (attendance.rows.some(row => row.status === 'no_show')) fail(409, 'This session has a no-show record. Contact support before settling points.');
          const partnerId = String(session.teacher_id) === user.userId ? session.learner_id : session.teacher_id;
          // Each participant confirms the other person's attendance. Both confirmations are required.
          await client.query(`INSERT INTO skilltrade.attendance (session_id,user_id,status,confirmed_by,confirmed_at)
            VALUES ($1,$2,'attended',$3,now()) ON CONFLICT (session_id,user_id) DO UPDATE
            SET status='attended',confirmed_by=EXCLUDED.confirmed_by,confirmed_at=EXCLUDED.confirmed_at`, [id, partnerId, user.userId]);
          const confirmations = await client.query(`SELECT count(DISTINCT confirmed_by)::int AS total FROM skilltrade.attendance
            WHERE session_id=$1 AND status='attended' AND confirmed_by IN ($2,$3)
            AND user_id <> confirmed_by`, [id, session.teacher_id, session.learner_id]);
          if (confirmations.rows[0].total < 2) {
            data = { settled: false, message: 'Your confirmation is saved. Waiting for the other participant. No points have moved yet.' };
          } else {
            const exchange = (await client.query('SELECT * FROM skilltrade.session_exchanges WHERE session_id=$1', [id])).rows[0];
            if (!exchange && await availablePoints(client, String(session.learner_id)) < Number(session.point_cost)) fail(409, 'The learner does not have enough points. No payment or completion was saved.');
            await client.query("UPDATE skilltrade.sessions SET status='completed' WHERE session_id=$1", [id]);
            // Do not use ON CONFLICT here: the BEFORE INSERT ledger trigger changes balances.
            // The locked session and existing-payment check make repeats safe without rerunning that trigger.
            if (!await settleExchange(client, session)) await client.query(`INSERT INTO skilltrade.point_transactions
              (session_id,from_user_id,to_user_id,amount,type,idempotency_key) VALUES ($1,$2,$3,$4,'session',$5)`,
            [id, session.learner_id, session.teacher_id, session.point_cost, `session-${id}-settled`]);
            data = { settled: true, message: exchange ? (exchange.kind === 'community' ? 'Free community session completed. No points were earned or spent. You can now rate your session.' : exchange.kind === 'swap' ? 'Session completed. Teaching points awarded; no learning points charged. Check your linked return lesson.' : 'Session completed. Reserved learning points spent and teaching reward saved.') : 'Both confirmations are saved. Session completed and points transferred. You can now rate your session.' };
          }
        }
        await client.query('COMMIT'); transaction = false;
      }
      if (transaction) { await client.query('COMMIT'); transaction = false; }
      send(res, 200, data);
    } catch (error) {
      if (transaction) await client.query('ROLLBACK').catch(() => {});
      if (!error.status) console.error('Points request failed:', error.code || 'database error');
      send(res, error.status || 503, { error: error.status ? error.message : 'Could not load or save points. Please try again.' });
    } finally { if (client) client.release(); }
    return true;
  };
}
module.exports = { createPointRoutes };
