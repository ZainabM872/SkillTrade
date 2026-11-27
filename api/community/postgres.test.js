const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const { Pool } = require('pg');
const argon2 = require('argon2');
const { createAuthRoutes, isProtectedWrite } = require('../auth/routes');
const { createCommunityRoutes } = require('./routes');

// This suite is allowed to mutate only a newly created disposable test database.
test('PostgreSQL: three roles, reports, hiding, auditing, account management and refresh', {
  skip: !process.env.COMMUNITY_TEST_DATABASE,
}, async t => {
  assert.match(process.env.COMMUNITY_TEST_DATABASE, /^skilltrade_community_test_\d+$/);
  const pool = new Pool({ host: '127.0.0.1', port: 3307, user: 'postgres', database: process.env.COMMUNITY_TEST_DATABASE,
    password: fs.readFileSync(require('node:path').join(__dirname, '../../secrets/db_password.txt'), 'utf8').trim() });
  t.after(() => pool.end());
  const password = 'isolated-community-test';
  await pool.query('UPDATE skilltrade.users SET password_hash=$1', [await argon2.hash(password)]);
  const auth = createAuthRoutes({ pool });
  const handle = createCommunityRoutes({ pool, authenticate: auth.authenticate, isProtectedWrite });
  const server = http.createServer(async (req, res) => {
    const path = new URL(req.url, 'http://localhost').pathname;
    if (await auth.handleAuthRequest(req, res, path)) return;
    if (await handle(req, res, path)) return;
    res.writeHead(404); res.end('{}');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const cookies = {};
  async function call(actor, path, method = 'GET', body, expected = 200) {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
      method, headers: { 'Content-Type': 'application/json', 'X-SkillTrade-Request': '1', Cookie: cookies[actor] || '' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const data = await res.json(); assert.equal(res.status, expected, JSON.stringify(data));
    if (res.headers.has('set-cookie')) cookies[actor] = res.headers.get('set-cookie').split(';')[0];
    return data;
  }
  for (const [actor, id] of [['user', 2], ['mod', 4], ['admin', 5]]) {
    const { rows } = await pool.query('SELECT email FROM skilltrade.users WHERE user_id=$1', [id]);
    await call(actor, '/api/auth/login', 'POST', { email: rows[0].email, password });
  }
  for (const actor of ['user', 'mod', 'admin']) assert.ok((await call(actor, '/api/auth/me')).user);
  await call('user', '/api/moderation/reports', 'GET', undefined, 403);
  await call('mod', '/api/admin/users', 'GET', undefined, 403);
  const context=await call('user','/api/report-options?targetId=1');
  assert.equal(context.listings.length,1);assert.equal(context.listings[0].id,'1');assert.ok(context.listings[0].description);
  await call('user','/api/report-options?targetId=demo','GET',undefined,400);
  const report = await call('user', '/api/reports', 'POST', { targetType: 'listing', targetId: '1', reason: 'Misleading listing for test' }, 201);
  const id = report.report.report_id;
  await call('user', '/api/reports', 'POST', { targetType: 'listing', targetId: '1', reason: 'Duplicate test report' }, 409);
  await call('user', '/api/reports', 'POST', { targetType: 'listing', targetId: '2', reason: 'Forged identity', reporter_id: '5' }, 400);
  const queue = await call('mod', '/api/moderation/reports'); assert.ok(queue.reports.some(r => r.report_id === id));
  await call('mod', `/api/moderation/reports/${id}`, 'PATCH', { action: 'hide', reason: 'Verified misleading content' });
  assert.equal((await pool.query('SELECT status FROM skilltrade.skill_listings WHERE listing_id=1')).rows[0].status, 'hidden');
  assert.equal((await call('user', '/api/reports')).reports.find(r => r.report_id === id).status, 'resolved');
  await call('mod', `/api/moderation/reports/${id}`, 'PATCH', { action: 'dismiss', reason: 'Duplicate handling attempt' }, 409);
  assert.equal((await pool.query('SELECT count(*)::int AS count FROM skilltrade.moderation_actions WHERE report_id=$1', [id])).rows[0].count, 1);
  const reviewReport = await call('user', '/api/reports', 'POST', { targetType: 'review', targetId: '1', reason: 'Inappropriate review example' }, 201);
  await call('mod', `/api/moderation/reports/${reviewReport.report.report_id}`, 'PATCH', { action: 'hide', reason: 'Review violates guidelines' });
  assert.equal((await pool.query('SELECT status FROM skilltrade.reviews WHERE review_id=1')).rows[0].status, 'hidden');
  // Force a database audit failure: the actual content mutation must roll back too.
  const rollbackReport = await call('user', '/api/reports', 'POST', { targetType: 'listing', targetId: '2', reason: 'Rollback test example' }, 201);
  await pool.query("ALTER TABLE skilltrade.moderation_actions ADD CONSTRAINT test_audit_failure CHECK (reason <> 'Reject this audit')");
  await call('mod', `/api/moderation/reports/${rollbackReport.report.report_id}`, 'PATCH', { action: 'hide', reason: 'Reject this audit' }, 503);
  assert.equal((await pool.query('SELECT status FROM skilltrade.skill_listings WHERE listing_id=2')).rows[0].status, 'active');
  await pool.query('ALTER TABLE skilltrade.moderation_actions DROP CONSTRAINT test_audit_failure');
  await call('admin', '/api/admin/users/5', 'PATCH', { role: 'student', reason: 'Self demotion attempt' }, 409);
  await call('admin', '/api/admin/users/2', 'PATCH', { role: 'moderator', reason: 'Appoint a new moderator' });
  await call('user', '/api/auth/me', 'GET', undefined, 401);
  assert.equal((await pool.query('SELECT role FROM skilltrade.users WHERE user_id=2')).rows[0].role, 'moderator');
  await call('admin', '/api/admin/users/4', 'PATCH', { accountStatus: 'restricted', reason: 'Temporarily restrict moderator' });
  await call('mod', '/api/moderation/reports', 'GET', undefined, 401);
  const modEmail = (await pool.query('SELECT email FROM skilltrade.users WHERE user_id=4')).rows[0].email;
  await call('mod', '/api/auth/login', 'POST', { email: modEmail, password }, 401);
  await call('admin', '/api/admin/users/4', 'PATCH', { accountStatus: 'active', reason: 'Restore moderator access' });
  await call('mod', '/api/auth/login', 'POST', { email: modEmail, password });
  assert.ok((await call('mod', '/api/moderation/actions')).actions.some(a => a.type === 'role_change'));
  const users = await call('admin', '/api/admin/users');
  assert.ok(users.users.every(u => !('password_hash' in u)));
});
