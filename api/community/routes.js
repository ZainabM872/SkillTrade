const {prepareAttendanceReview,resolveAttendanceReport,ATTENDANCE_PREFIX} = require('../attendance/routes');
// Community tools share the existing login, reports, and moderation tables.
function createCommunityRoutes({ pool, authenticate, isProtectedWrite }) {
  const staffRoles = ['moderator', 'admin'];
  const send = (res, status, data) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(data));
  };
  function fail(status, message) { throw Object.assign(new Error(message), { status }); }
  function validId(id) {
    return typeof id === 'string' && /^[1-9]\d{0,18}$/.test(id) && BigInt(id) <= 9223372036854775807n;
  }
  async function readBody(req, allowed) {
    let raw = '';
    let size = 0;
    for await (const chunk of req) {
      size += Buffer.byteLength(chunk);
      if (size > 12000) fail(413, 'This request is too large.');
      raw += chunk;
    }
    let data;
    try { data = JSON.parse(raw); } catch { fail(400, 'Send valid JSON.'); }
    if (!data || Array.isArray(data) || typeof data !== 'object' || Object.keys(data).some(key => !allowed.includes(key))) {
      fail(400, 'The request contains unsupported fields.');
    }
    return data;
  }
  function reasonFrom(data) {
    if (typeof data.reason !== 'string' || data.reason.trim().length < 5 || data.reason.trim().length > 1000) {
      fail(400, 'Explain the reason using 5 to 1,000 characters.');
    }
    return data.reason.trim();
  }
  async function logAction(client, user, type, reason, { reportId = null, targetUserId = null, details = {} } = {}) {
    await client.query(`INSERT INTO skilltrade.moderation_actions
      (report_id, actor_id, target_user_id, type, reason, details)
      VALUES ($1, $2, $3, $4, $5, $6)`, [reportId, user.userId, targetUserId, type, reason, JSON.stringify(details)]);
  }

  return async function handleCommunityRequest(req, res, pathname) {
    const reportAction = /^\/api\/moderation\/reports\/([^/]+)$/.exec(pathname);
    const accountAction = /^\/api\/admin\/users\/([^/]+)$/.exec(pathname);
    const known = ['/api/report-options', '/api/reports', '/api/moderation/reports', '/api/moderation/actions', '/api/admin/users'];
    if (!known.includes(pathname) && !reportAction && !accountAction) return false;
    const method = reportAction || accountAction ? 'PATCH' : pathname === '/api/reports' && req.method === 'POST' ? 'POST' : 'GET';
    if (req.method !== method) {
      res.setHeader('Allow', pathname === '/api/reports' ? 'GET, POST' : method);
      send(res, 405, { error: 'This method is not supported.' }); return true;
    }
    let client;
    let transaction = false;
    try {
      const user = await authenticate(req);
      if (!user || !validId(user.userId)) fail(401, 'Please log in to use community tools.');
      const needsAdmin = pathname.startsWith('/api/admin/');
      const needsStaff = pathname.startsWith('/api/moderation/');
      if (needsAdmin && user.role !== 'admin') fail(403, 'Only platform administrators can manage accounts.');
      if (needsStaff && !staffRoles.includes(user.role)) fail(403, 'Only moderators and administrators can review reports.');
      if (req.method !== 'GET' && !isProtectedWrite(req)) fail(403, 'Please submit this request from SkillTrade.');
      const id = reportAction?.[1] || accountAction?.[1];
      if (id && !validId(id)) fail(400, 'Choose a valid record.');
      client = await pool.connect();
      if (req.method !== 'GET') {
        await client.query('BEGIN'); transaction = true;
        // Serialize account management so two admins cannot remove one another at once.
        if (needsAdmin) await client.query("SELECT pg_advisory_xact_lock(hashtext('skilltrade-account-management'))");
        const current = await client.query(`SELECT role FROM skilltrade.users
          WHERE user_id=$1 AND account_status='active' FOR SHARE`, [user.userId]);
        if (!current.rows.length) fail(403, 'An active account is required.');
        user.role = current.rows[0].role;
        if (needsAdmin && user.role !== 'admin') fail(403, 'Administrator access is required.');
        if (needsStaff && !staffRoles.includes(user.role)) fail(403, 'Moderator access is required.');
      }
      let result;
      if (pathname === '/api/report-options') {
        const params = new URL(req.url, 'http://localhost').searchParams;
        const targetId = params.get('targetId');
        if (targetId && !validId(targetId)) fail(400, 'Invalid content ID.');
        const listings = await client.query(`SELECT l.listing_id AS id, l.title AS label, l.description, u.name AS author
          FROM skilltrade.skill_listings l JOIN skilltrade.users u ON u.user_id=l.teacher_id
          WHERE l.status='active' AND ($1::bigint IS NULL OR l.listing_id=$1) ORDER BY l.listing_id DESC LIMIT 200`,[targetId]);
        const reviews = await client.query(`SELECT r.review_id AS id, l.title || ' — ' || r.rating || '/5: ' ||
          left(coalesce(r.comment, ''), 100) AS label FROM skilltrade.reviews r
          JOIN skilltrade.sessions s ON s.session_id=r.session_id
          JOIN skilltrade.skill_listings l ON l.listing_id=s.listing_id
          WHERE r.status='visible' AND ($1::bigint IS NULL OR r.review_id=$1) ORDER BY r.review_id DESC LIMIT 200`,[targetId]);
        result = { listings: listings.rows, reviews: reviews.rows };
      } else if (pathname === '/api/reports' && req.method === 'POST') {
        const data = await readBody(req, ['targetType', 'targetId', 'reason']);
        const reason = reasonFrom(data);
        if (!['listing', 'review'].includes(data.targetType) || !validId(data.targetId)) fail(400, 'Choose a listing or review to report.');
        // Table names below come only from this fixed allowlist, never from user input.
        const table = data.targetType === 'listing' ? 'skill_listings' : 'reviews';
        const column = data.targetType === 'listing' ? 'listing_id' : 'review_id';
        await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`report:${user.userId}:${data.targetType}:${data.targetId}`]);
        const target = await client.query(`SELECT ${column} FROM skilltrade.${table} WHERE ${column}=$1 FOR SHARE`, [data.targetId]);
        if (!target.rows.length) fail(404, 'This content is no longer available.');
        const duplicate = await client.query(`SELECT report_id FROM skilltrade.reports WHERE reporter_id=$1 AND ${column}=$2
          AND status IN ('open','reviewing','escalated')`, [user.userId, data.targetId]);
        if (duplicate.rows.length) fail(409, 'You already have an open report for this content.');
        const saved = await client.query(`INSERT INTO skilltrade.reports (reporter_id, ${column}, reason)
          VALUES ($1,$2,$3) RETURNING report_id, status`, [user.userId, data.targetId, reason]);
        result = { report: saved.rows[0] };
      } else if (pathname === '/api/reports') {
        const reports = await client.query(`SELECT report_id, reason, status, created_at FROM skilltrade.reports
          WHERE reporter_id=$1 ORDER BY report_id DESC LIMIT 100`, [user.userId]);
        result = { reports: reports.rows };
      } else if (pathname === '/api/moderation/reports') {
        const reports = await client.query(`SELECT r.report_id, r.reason, r.status, r.created_at, r.listing_id, r.review_id, r.session_id,
          (SELECT name FROM skilltrade.users WHERE user_id=r.reporter_id) AS reporter_name,
          (SELECT name FROM skilltrade.users WHERE user_id=CASE WHEN attendance_session.teacher_id=r.reporter_id THEN attendance_session.learner_id ELSE attendance_session.teacher_id END) AS reported_partner,
          coalesce(l.title, review_listing.title, attendance_listing.title, 'Session ' || r.session_id, 'Account ' || r.reported_user_id,
          'Message ' || r.message_id) AS subject, v.comment AS review_comment,
          coalesce(l.status, v.status, attendance_session.status) AS content_status, coalesce(l.description,review_listing.description,attendance_listing.description) AS listing_description, v.rating AS review_rating,
          CASE WHEN r.session_id IS NOT NULL THEN jsonb_build_object('start_time',attendance_session.start_time,'end_time',attendance_session.end_time,
          'concerns',(SELECT jsonb_agg(jsonb_build_object('report_id',other.report_id,'reason',other.reason,'reporter',person.name)) FROM skilltrade.reports other JOIN skilltrade.users person ON person.user_id=other.reporter_id WHERE other.session_id=r.session_id AND other.reason LIKE 'Attendance: %'),
          'participants',(SELECT jsonb_agg(jsonb_build_object('name',person.name,'arrived_at',a.arrived_at,'met_at',a.met_at,'status',a.status))
           FROM skilltrade.users person LEFT JOIN skilltrade.attendance a ON a.user_id=person.user_id AND a.session_id=r.session_id
           WHERE person.user_id IN (attendance_session.teacher_id,attendance_session.learner_id))) END AS attendance_details
          FROM skilltrade.reports r LEFT JOIN skilltrade.sessions attendance_session ON attendance_session.session_id=r.session_id
          LEFT JOIN skilltrade.skill_listings attendance_listing ON attendance_listing.listing_id=attendance_session.listing_id
          LEFT JOIN skilltrade.skill_listings l ON l.listing_id=r.listing_id
          LEFT JOIN skilltrade.reviews v ON v.review_id=r.review_id
          LEFT JOIN skilltrade.sessions s ON s.session_id=v.session_id
          LEFT JOIN skilltrade.skill_listings review_listing ON review_listing.listing_id=s.listing_id
          ORDER BY CASE WHEN r.status IN ('open','reviewing','escalated') THEN 0 ELSE 1 END, r.report_id DESC LIMIT 100`);
        result = { reports: reports.rows };
      } else if (reportAction) {
        const data = await readBody(req, ['action', 'reason']);
        const reason = reasonFrom(data);
        if (!['resolve', 'dismiss', 'hide', 'no_show', 'both_attended'].includes(data.action)) fail(400, 'Choose resolve, dismiss, or hide.');
        const preview=(await client.query('SELECT * FROM skilltrade.reports WHERE report_id=$1',[id])).rows[0];
        if (preview?.session_id && preview.reason.startsWith(ATTENDANCE_PREFIX)) await prepareAttendanceReview(client,preview,user.userId);
        const found = await client.query('SELECT * FROM skilltrade.reports WHERE report_id=$1 FOR UPDATE', [id]);
        const report = found.rows[0];
        if (!report) fail(404, 'Report not found.');
        if (['resolved', 'dismissed'].includes(report.status)) fail(409, 'Another staff member has already closed this report. Refresh the queue.');
        const attendanceReport = report.session_id && report.reason.startsWith(ATTENDANCE_PREFIX);
        if (attendanceReport) await resolveAttendanceReport(client,report,data.action);
        else if (['no_show','both_attended'].includes(data.action)) fail(400,'This is not an attendance report.');
        if (data.action === 'hide') {
          if (report.listing_id) await client.query("UPDATE skilltrade.skill_listings SET status='hidden' WHERE listing_id=$1", [report.listing_id]);
          else if (report.review_id) await client.query("UPDATE skilltrade.reviews SET status='hidden' WHERE review_id=$1", [report.review_id]);
          else fail(400, 'Only reported listings and reviews can be hidden here.');
        }
        const status = data.action === 'dismiss' ? 'dismissed' : 'resolved';
        await client.query('UPDATE skilltrade.reports SET status=$1, assigned_to=$2 WHERE report_id=$3', [status, user.userId, id]);
        if (attendanceReport) await client.query("UPDATE skilltrade.reports SET status=$1,assigned_to=$2 WHERE session_id=$3 AND reason LIKE 'Attendance: %' AND status IN ('open','reviewing','escalated')",[status,user.userId,report.session_id]);
        await logAction(client, user, data.action === 'hide' ? 'hide_content' : 'resolve', reason,
          { reportId: id, details: { action: data.action, status, listingId: report.listing_id, reviewId: report.review_id, sessionId:report.session_id, attendanceOutcome:attendanceReport ? data.action : undefined } });
        result = { message: attendanceReport ? (data.action==='no_show' ? 'No-show confirmed. No points charged; reliability updated.' : 'Attendance report closed. Session completion is available again.') : data.action === 'hide' ? 'Content hidden and report resolved.' : `Report ${status}.` };
      } else if (pathname === '/api/admin/users') {
        const users = await client.query(`SELECT user_id, name, email, role, account_status FROM skilltrade.users ORDER BY user_id LIMIT 500`);
        result = { users: users.rows };
      } else if (accountAction) {
        const data = await readBody(req, ['role', 'accountStatus', 'reason']);
        const reason = reasonFrom(data);
        const roleChange = data.role !== undefined;
        if (roleChange === (data.accountStatus !== undefined)) fail(400, 'Change either a role or account status, one at a time.');
        if (roleChange && !['student', 'moderator', 'admin'].includes(data.role)) fail(400, 'Choose a valid role.');
        if (!roleChange && !['active', 'restricted'].includes(data.accountStatus)) fail(400, 'Choose active or restricted.');
        if (id === user.userId) fail(409, 'Ask another administrator to change your own account.');
        const found = await client.query('SELECT user_id, role, account_status FROM skilltrade.users WHERE user_id=$1 FOR UPDATE', [id]);
        const target = found.rows[0];
        if (!target) fail(404, 'Account not found.');
        if (target.account_status === 'deactivated') fail(409, 'Deactivated accounts cannot be changed from this page.');
        if (roleChange ? target.role === data.role : target.account_status === data.accountStatus) fail(409, 'This account already has that value.');
        // Do not remove the last active administrator, even if the current session changes concurrently.
        if (target.role === 'admin' && target.account_status === 'active' && (roleChange ? data.role !== 'admin' : data.accountStatus !== 'active')) {
          const admins = await client.query("SELECT user_id FROM skilltrade.users WHERE role='admin' AND account_status='active'");
          if (admins.rows.length <= 1) fail(409, 'Keep at least one active platform administrator.');
        }
        if (roleChange) await client.query('UPDATE skilltrade.users SET role=$1 WHERE user_id=$2', [data.role, id]);
        else await client.query('UPDATE skilltrade.users SET account_status=$1 WHERE user_id=$2', [data.accountStatus, id]);
        await client.query('DELETE FROM skilltrade.login_sessions WHERE user_id=$1', [id]);
        await logAction(client, user, roleChange ? 'role_change' : 'restriction', reason, {
          targetUserId: id, details: roleChange ? { previousRole: target.role, role: data.role } : { previousStatus: target.account_status, accountStatus: data.accountStatus },
        });
        result = { message: 'Account updated. Its existing sessions have been signed out.' };
      } else {
        const actions = await client.query(`SELECT a.action_id, a.type, a.reason, a.created_at, u.name AS actor_name
          FROM skilltrade.moderation_actions a JOIN skilltrade.users u ON u.user_id=a.actor_id
          ORDER BY a.action_id DESC LIMIT 30`);
        result = { actions: actions.rows };
      }
      if (transaction) { await client.query('COMMIT'); transaction = false; }
      send(res, req.method === 'POST' ? 201 : 200, result);
    } catch (error) {
      if (transaction) await client.query('ROLLBACK').catch(() => {});
      if (!error.status) console.error('Community request failed:', error.code || 'database error');
      send(res, error.status || 503, { error: error.status ? error.message : 'Community tools are temporarily unavailable. Please try again.' });
    } finally { if (client) client.release(); }
    return true;
  };
}
module.exports = { createCommunityRoutes };
