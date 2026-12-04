const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { createGoalRoutes } = require('./routes');

async function startServer(t, { signedIn = true } = {}) {
  const goals = new Map();
  let nextId = 1;
  const pool = {
    async query(_sql, [userId]) {
      return {
        rows: [...goals.values()]
          .filter((goal) => goal.userId === userId)
          .map(({ goal_id, title, status, created_at, progress_percent }) => ({
            goal_id, title, status, created_at, progress_percent,
          })),
      };
    },
    async connect() {
      return {
        async query(sql, params = []) {
          const statement = sql.replace(/\s+/g, ' ').trim();
          if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(statement)) return { rows: [] };
          if (statement.startsWith('INSERT INTO skilltrade.learning_goals')) {
            const goal = {
              goal_id: String(nextId++),
              userId: params[0],
              title: params[1],
              status: 'active',
              created_at: '2026-12-03T00:00:00.000Z',
              progress_percent: 0,
            };
            goals.set(goal.goal_id, goal);
            return { rows: [goal] };
          }
          if (statement.startsWith('INSERT INTO skilltrade.goal_progress')) {
            const goal = goals.get(String(params[0]));
            if (goal) goal.progress_percent = params[1];
            return { rows: [] };
          }
          if (statement.startsWith('SELECT status FROM skilltrade.learning_goals')) {
            const goal = goals.get(String(params[0]));
            return { rows: goal && goal.userId === params[1] ? [{ status: goal.status }] : [] };
          }
          if (statement.startsWith('UPDATE skilltrade.learning_goals SET status')) {
            const goal = goals.get(String(params[1]));
            if (goal) goal.status = params[0];
            return { rows: [] };
          }
          if (statement.startsWith('SELECT goal_id, title, status, created_at')) {
            const goal = goals.get(String(params[0]));
            return { rows: goal && goal.userId === params[1] ? [goal] : [] };
          }
          if (statement.startsWith('SELECT goal_id FROM skilltrade.learning_goals')) {
            const goal = goals.get(String(params[0]));
            return { rows: goal && goal.userId === params[1] ? [{ goal_id: goal.goal_id }] : [] };
          }
          if (statement.startsWith('DELETE FROM skilltrade.goal_progress')) return { rows: [] };
          if (statement.startsWith('DELETE FROM skilltrade.learning_goals')) {
            goals.delete(String(params[0]));
            return { rows: [] };
          }
          throw new Error(`Unexpected SQL in test: ${statement}`);
        },
        release() {},
      };
    },
  };
  const handle = createGoalRoutes({
    pool,
    authenticate: async () => signedIn ? { userId: '7' } : null,
    isProtectedWrite: (req) => req.headers['x-skilltrade-request'] === '1',
  });
  const server = http.createServer(async (req, res) => {
    if (!await handle(req, res, new URL(req.url, 'http://localhost').pathname)) {
      res.writeHead(404);
      res.end('{}');
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}`;
}

function jsonRequest(url, method, body) {
  return fetch(url, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'X-SkillTrade-Request': '1',
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

test('create, update, reload, and delete goals', async (t) => {
  const baseUrl = await startServer(t);
  const created = await jsonRequest(`${baseUrl}/api/goals`, 'POST', { title: 'Learn Spanish' });
  assert.equal(created.status, 201);
  const { goal } = await created.json();

  const updated = await jsonRequest(
    `${baseUrl}/api/goals/${goal.goal_id}/progress`,
    'POST',
    { progressPercent: 35 }
  );
  assert.equal(updated.status, 200);

  const loaded = await fetch(`${baseUrl}/api/goals`);
  assert.equal(loaded.status, 200);
  assert.deepEqual((await loaded.json()).goals.map(({ title, progress_percent }) => ({
    title,
    progress_percent,
  })), [{ title: 'Learn Spanish', progress_percent: 35 }]);

  const deleted = await jsonRequest(`${baseUrl}/api/goals/${goal.goal_id}`, 'DELETE');
  assert.equal(deleted.status, 200);
  assert.deepEqual((await (await fetch(`${baseUrl}/api/goals`)).json()).goals, []);
});

test('goal reads require an authenticated user', async (t) => {
  const baseUrl = await startServer(t, { signedIn: false });
  const response = await fetch(`${baseUrl}/api/goals`);
  assert.equal(response.status, 401);
});
