const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { createGoalRoutes } = require('./routes');

async function startServer(t, { signedIn = true } = {}) {
  const activeListings = [
    { listing_id: '11', title: 'Guitar lessons', teacher_id: '8', teacher_name: 'Alex', category: 'Music' },
    { listing_id: '12', title: 'Music theory', teacher_id: '9', teacher_name: 'Sam', category: 'Music' },
    { listing_id: '13', title: 'Piano lessons', teacher_id: '10', teacher_name: 'Taylor', category: 'Music' },
    { listing_id: '14', title: 'My piano lessons', teacher_id: '7', teacher_name: 'Current user', category: 'Music' },
  ];
  const completedSessions = [
    { learner_id: '7', listing_id: '11' },
    { learner_id: '7', listing_id: '12' },
    { learner_id: '7', listing_id: '13' },
    { learner_id: '8', listing_id: '11' },
  ];
  const goals = new Map();
  let nextId = 1;

  function goalRows(userId) {
    return [...goals.values()]
      .filter((goal) => goal.userId === userId)
      .map((goal) => ({
        goal_id: goal.goal_id,
        title: goal.title,
        status: goal.status,
        created_at: goal.created_at,
        target_sessions: goal.target_sessions,
        completed_sessions: completedSessions.filter((session) =>
          session.learner_id === userId && goal.listingIds.includes(session.listing_id)
        ).length,
      }));
  }

  function listingRows(goalIds) {
    const selectedGoalIds = new Set(goalIds.map(String));
    return [...goals.values()]
      .filter((goal) => selectedGoalIds.has(String(goal.goal_id)))
      .flatMap((goal) => activeListings
        .filter((listing) => goal.listingIds.includes(listing.listing_id))
        .map((listing) => ({ goal_id: goal.goal_id, ...listing })));
  }

  const pool = {
    async query(sql, params = []) {
      const statement = sql.replace(/\s+/g, ' ').trim();
      if (statement.startsWith('SELECT g.goal_id')) {
        return { rows: goalRows(params[0]) };
      }
      if (statement.startsWith('SELECT l.listing_id, l.title')) {
        return {
          rows: activeListings.filter((listing) => listing.teacher_id !== params[0]),
        };
      }
      if (statement.startsWith('SELECT gl.goal_id, l.listing_id')) {
        return { rows: listingRows(params[0]) };
      }
      throw new Error(`Unexpected SQL in test: ${statement}`);
    },
    async connect() {
      return {
        async query(sql, params = []) {
          const statement = sql.replace(/\s+/g, ' ').trim();
          if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(statement)) return { rows: [] };
          if (statement.startsWith('SELECT l.listing_id')) {
            return {
              rows: activeListings.filter((listing) =>
                params[0].includes(listing.listing_id) && listing.teacher_id !== params[1]
              ),
            };
          }
          if (statement.startsWith('INSERT INTO skilltrade.learning_goals')) {
            const goal = {
              goal_id: String(nextId++),
              userId: params[0],
              title: params[1],
              target_sessions: params[2],
              status: 'active',
              created_at: '2026-12-03T00:00:00.000Z',
              listingIds: [],
            };
            goals.set(goal.goal_id, goal);
            return { rows: [{ goal_id: goal.goal_id }] };
          }
          if (statement.startsWith('UPDATE skilltrade.learning_goals')) {
            const goal = goals.get(String(params[0]));
            Object.assign(goal, { title: params[2], target_sessions: params[3] });
            return { rows: [] };
          }
          if (statement.startsWith('DELETE FROM skilltrade.learning_goal_listings')) {
            goals.get(String(params[0])).listingIds = [];
            return { rows: [] };
          }
          if (statement.startsWith('INSERT INTO skilltrade.learning_goal_listings')) {
            const goal = goals.get(String(params[0]));
            goal.listingIds = params[1];
            return { rows: [] };
          }
          if (statement.startsWith('SELECT gl.goal_id, l.listing_id')) {
            return { rows: listingRows(params[0]) };
          }
          if (statement.startsWith('SELECT g.goal_id')) {
            return { rows: goalRows(params[0]) };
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

test('goal progress counts completed learner sessions on linked listings', async (t) => {
  const baseUrl = await startServer(t);
  const created = await jsonRequest(`${baseUrl}/api/goals`, 'POST', {
    title: 'Practice music',
    targetSessions: 5,
    listingIds: ['11', '12'],
  });
  assert.equal(created.status, 201);
  const { goal } = await created.json();
  assert.equal(goal.completed_sessions, 2);
  assert.equal(goal.target_sessions, 5);
  assert.equal(goal.progress_percent, 40);
  assert.deepEqual(goal.listings.map((listing) => listing.title), [
    'Guitar lessons',
    'Music theory',
  ]);

  const loaded = await fetch(`${baseUrl}/api/goals`);
  assert.equal(loaded.status, 200);
  const [loadedGoal] = (await loaded.json()).goals;
  assert.deepEqual({
    completed_sessions: loadedGoal.completed_sessions,
    progress_percent: loadedGoal.progress_percent,
    listings: loadedGoal.listings.map((listing) => listing.title),
  }, {
    completed_sessions: 2,
    progress_percent: 40,
    listings: ['Guitar lessons', 'Music theory'],
  });

  const deleted = await jsonRequest(`${baseUrl}/api/goals/${goal.goal_id}`, 'DELETE');
  assert.equal(deleted.status, 200);
  assert.deepEqual((await (await fetch(`${baseUrl}/api/goals`)).json()).goals, []);
});

test('goal creation rejects invalid targets and inactive listings', async (t) => {
  const baseUrl = await startServer(t);
  const invalidTarget = await jsonRequest(`${baseUrl}/api/goals`, 'POST', {
    title: 'Practice music',
    targetSessions: 0,
    listingIds: ['11'],
  });
  assert.equal(invalidTarget.status, 400);

  const inactiveListing = await jsonRequest(`${baseUrl}/api/goals`, 'POST', {
    title: 'Practice music',
    targetSessions: 3,
    listingIds: ['99'],
  });
  assert.equal(inactiveListing.status, 400);

  const ownListing = await jsonRequest(`${baseUrl}/api/goals`, 'POST', {
    title: 'Practice music',
    targetSessions: 3,
    listingIds: ['14'],
  });
  assert.equal(ownListing.status, 400);
});

test('goal edits update title, target, listings, and derived progress', async (t) => {
  const baseUrl = await startServer(t);
  const created = await jsonRequest(`${baseUrl}/api/goals`, 'POST', {
    title: 'Practice music',
    targetSessions: 5,
    listingIds: ['11', '12'],
  });
  const { goal: originalGoal } = await created.json();

  const updated = await jsonRequest(`${baseUrl}/api/goals/${originalGoal.goal_id}`, 'PATCH', {
    title: 'Practice piano',
    targetSessions: 4,
    listingIds: ['12', '13'],
  });
  assert.equal(updated.status, 200);
  const { goal } = await updated.json();
  assert.equal(goal.title, 'Practice piano');
  assert.equal(goal.target_sessions, 4);
  assert.equal(goal.completed_sessions, 2);
  assert.equal(goal.progress_percent, 50);
  assert.deepEqual(goal.listings.map((listing) => listing.title), [
    'Music theory',
    'Piano lessons',
  ]);

  const rejected = await jsonRequest(`${baseUrl}/api/goals/${goal.goal_id}`, 'PATCH', {
    title: 'Practice piano',
    targetSessions: 4,
    listingIds: ['14'],
  });
  assert.equal(rejected.status, 400);
});

test('learning listings exclude listings owned by the signed-in user', async (t) => {
  const baseUrl = await startServer(t);
  const response = await fetch(`${baseUrl}/api/goals/listings`);
  assert.equal(response.status, 200);
  const listings = await response.json();
  assert.deepEqual(listings.map((listing) => listing.listing_id), ['11', '12', '13']);
});

test('manual percentage updates are no longer available', async (t) => {
  const baseUrl = await startServer(t);
  const response = await jsonRequest(
    `${baseUrl}/api/goals/1/progress`,
    'POST',
    { progressPercent: 35 }
  );
  assert.equal(response.status, 404);
});

test('goal reads require an authenticated user', async (t) => {
  const baseUrl = await startServer(t, { signedIn: false });
  const response = await fetch(`${baseUrl}/api/goals`);
  assert.equal(response.status, 401);

  const listings = await fetch(`${baseUrl}/api/goals/listings`);
  assert.equal(listings.status, 401);
});
