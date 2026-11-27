const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { createCommunityRoutes } = require('./routes');

async function request(t, { role = 'student', signedIn = true, path = '/api/moderation/reports', method = 'GET', protectedWrite = true, body = {}, databaseError = false } = {}) {
  const queries = [];
  const client = { async query(sql) { queries.push(sql); if (databaseError) throw new Error('private database detail'); return { rows: [] }; }, release() {} };
  const handle = createCommunityRoutes({ pool: { connect: async () => client },
    authenticate: async () => signedIn ? { userId: '2', role } : null,
    isProtectedWrite: req => req.headers['x-skilltrade-request'] === '1',
  });
  const server = http.createServer(async (req, res) => {
    if (!await handle(req, res, new URL(req.url, 'http://localhost').pathname)) { res.writeHead(404); res.end('{}'); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const response = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
    method, headers: { 'Content-Type': 'application/json', ...(protectedWrite ? { 'X-SkillTrade-Request': '1' } : {}) },
    ...(method !== 'GET' ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, data: await response.json(), queries };
}

test('community tools require login', async t => {
  const result = await request(t, { signedIn: false, path: '/api/reports' });
  assert.equal(result.status, 401); assert.equal(result.queries.length, 0);
});
for (const path of ['/api/moderation/reports', '/api/moderation/actions', '/api/admin/users']) {
  test(`ordinary users cannot access ${path}`, async t => {
    const result = await request(t, { path });
    assert.equal(result.status, 403); assert.equal(result.queries.length, 0);
  });
}
test('moderators cannot manage accounts', async t => {
  const result = await request(t, { role: 'moderator', path: '/api/admin/users/3', method: 'PATCH', body: { role: 'admin', reason: 'Forged promotion' } });
  assert.equal(result.status, 403); assert.equal(result.queries.length, 0);
});
for (const role of ['moderator', 'admin']) {
  test(`${role} can read the report queue`, async t => {
    const result = await request(t, { role }); assert.equal(result.status, 200); assert.deepEqual(result.data.reports, []);
  });
}
test('admin can read accounts', async t => {
  const result = await request(t, { role: 'admin', path: '/api/admin/users' }); assert.equal(result.status, 200);
});
test('writes reject cross-site forms before accessing the database', async t => {
  const result = await request(t, { role: 'admin', path: '/api/admin/users/3', method: 'PATCH', protectedWrite: false });
  assert.equal(result.status, 403); assert.equal(result.queries.length, 0);
});
test('invalid record ids never reach the database', async t => {
  const result = await request(t, { role: 'admin', path: '/api/admin/users/0', method: 'PATCH' });
  assert.equal(result.status, 400); assert.equal(result.queries.length, 0);
});
test('unsupported methods do not read or mutate records', async t => {
  const result = await request(t, { role: 'admin', path: '/api/admin/users', method: 'POST' }); assert.equal(result.status, 405);
});
test('database errors do not expose private information', async t => {
  const result = await request(t, { role: 'admin', path: '/api/admin/users', databaseError: true });
  assert.equal(result.status, 503); assert.doesNotMatch(JSON.stringify(result.data), /private database/);
});
