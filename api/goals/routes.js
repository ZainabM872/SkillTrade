
// server.js calls this once and passes in the database and login helpers
function createGoalRoutes({ pool, authenticate, isProtectedWrite }) {
  // send a JSON response back to the browser
  function send(res, status, data) {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(data));
  }

  // keep the error's HTTP status so the request handler can send it to the browser
  function fail(status, message) {
    throw Object.assign(new Error(message), { status });
  }

  // goal IDs come from URLs as strings, so check the format and the database BIGINT limit
  function validId(id) {
    return typeof id === 'string'
      && /^[1-9]\d{0,18}$/.test(id)
      && BigInt(id) <= 9223372036854775807n;
  }

  // read the JSON the browser sent and only accept fields this action uses
  async function readBody(req, allowedFields) {
    let raw = '';
    let size = 0;
    for await (const chunk of req) {
      size += Buffer.byteLength(chunk);
      if (size > 12000) fail(413, 'This request is too large.');
      raw += chunk;
    }

    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      fail(400, 'Send valid JSON.');
    }
    if (!body || Array.isArray(body) || typeof body !== 'object'
      || Object.keys(body).some(field => !allowedFields.includes(field))) {
      fail(400, 'The request contains unsupported fields.');
    }
    return body;
  }

  // load this user's saved goals and their latest progress for the profile
  // New change: Must also pull goal progress, counts completed sessions where the goal owner was the learner and the session’s listing is linked to the goal
  // percentage is calculated from this. 
  // also display if the goal is calculated or not 
  async function populateGoals(db, user) {
    const result = await db.query(`SELECT g.goal_id, g.title, g.status, g.created_at, g.target_sessions,
  (SELECT count(*)::int
   FROM skilltrade.sessions s
   WHERE s.learner_id = g.user_id
     AND s.status = 'completed'
     AND EXISTS (
       SELECT 1
       FROM skilltrade.learning_goal_listings gl
       WHERE gl.goal_id = g.goal_id
         AND gl.listing_id = s.listing_id
     )
  ) AS completed_sessions
FROM skilltrade.learning_goals g
WHERE g.user_id = $1
ORDER BY g.created_at DESC, g.goal_id DESC`, [user.userId]);
    return result.rows.map((goal) => {
  const completed = Number(goal.completed_sessions);
  const target = Number(goal.target_sessions);

  return {
    ...goal,
    progress_percent: Math.min(100, Math.floor((completed / target) * 100)),
    status: goal.status === "archived"
      ? "archived"
      : completed >= target ? "completed" : "active",
  };
});
  }

  // create a goal for the signed-in user and start its progress history at 0%
  // New change, goal creation now asks the user for target sessions and which listings they want to link their goal to 
  async function addGoal(client, req, user) {
  const body = await readBody(req, ['title', 'targetSessions', 'listingIds']);

  if (typeof body.title !== 'string' || !body.title.trim() || body.title.trim().length > 160) {
    fail(400, 'Enter a goal title between 1 and 160 characters.');
  }
  if (!Number.isSafeInteger(body.targetSessions)
    || body.targetSessions < 1 || body.targetSessions > 2147483647) {
    fail(400, 'Choose a whole-number session target greater than zero.');
  }
  if (!Array.isArray(body.listingIds) || body.listingIds.length === 0
    || body.listingIds.length > 100 || body.listingIds.some(id => !validId(id))
    || new Set(body.listingIds).size !== body.listingIds.length) {
    fail(400, 'Choose one or more active listings for this goal.');
  }

  const activeListings = await client.query(`SELECT l.listing_id
    FROM skilltrade.skill_listings l
    JOIN skilltrade.users teacher ON teacher.user_id=l.teacher_id
    WHERE l.listing_id=ANY($1::bigint[]) AND l.status='active'
      AND teacher.account_status='active'
    FOR SHARE OF l`, [body.listingIds]);
  if (activeListings.rows.length !== body.listingIds.length) {
    fail(400, 'One or more selected listings are no longer active. Refresh and choose again.');
  }

  const created = await client.query(`INSERT INTO skilltrade.learning_goals
      (user_id, title, target_sessions)
    VALUES ($1, $2, $3)
    RETURNING goal_id`,
  [user.userId, body.title.trim(), body.targetSessions]);

  const goalId = created.rows[0].goal_id;
  await client.query(`INSERT INTO skilltrade.learning_goal_listings (goal_id, listing_id)
    SELECT $1, listing_id FROM unnest($2::bigint[]) AS selected(listing_id)`,
  [goalId, body.listingIds]);

  return (await populateGoals(client, user))
    .find(goal => goal.goal_id === goalId);
}

  // save a new percentage in the history instead of replacing the previous update
  async function updateProgress(client, goalId, req, user) {
    const body = await readBody(req, ['progressPercent', 'note']);
    if (!Number.isInteger(body.progressPercent) || body.progressPercent < 0 || body.progressPercent > 100) {
      fail(400, 'Progress must be a whole number from 0 to 100.');
    }
    if (body.note !== undefined
      && (typeof body.note !== 'string' || body.note.length > 1000)) {
      fail(400, 'Progress notes must be 1,000 characters or fewer.');
    }

    // lock and check ownership so users can only update their own goals
    const found = await client.query(`SELECT status FROM skilltrade.learning_goals
      WHERE goal_id=$1 AND user_id=$2 FOR UPDATE`, [goalId, user.userId]);
    if (!found.rows.length) fail(404, 'Goal not found.');
    if (found.rows[0].status === 'archived') fail(409, 'Archived goals cannot be updated.');

    await client.query(`INSERT INTO skilltrade.goal_progress (goal_id, progress_percent, note)
      VALUES ($1, $2, $3)`, [goalId, body.progressPercent, body.note?.trim() || null]);

    // mark the goal completed at 100%, or active again if progress is lowered
    const status = body.progressPercent === 100 ? 'completed' : 'active';
    await client.query(`UPDATE skilltrade.learning_goals SET status=$1
      WHERE goal_id=$2 AND user_id=$3`, [status, goalId, user.userId]);
    const result = await client.query(`SELECT goal_id, title, status, created_at
      FROM skilltrade.learning_goals WHERE goal_id=$1 AND user_id=$2`,
    [goalId, user.userId]);
    return { ...result.rows[0], progress_percent: body.progressPercent };
  }

  // remove the saved progress rows first, then delete the goal they belong to
  async function deleteGoal(client, goalId, user) {
    const found = await client.query(`SELECT goal_id FROM skilltrade.learning_goals
      WHERE goal_id=$1 AND user_id=$2 FOR UPDATE`, [goalId, user.userId]);
    if (!found.rows.length) fail(404, 'Goal not found.');

    await client.query('DELETE FROM skilltrade.goal_progress WHERE goal_id=$1', [goalId]);
    await client.query(`DELETE FROM skilltrade.learning_goals
      WHERE goal_id=$1 AND user_id=$2`, [goalId, user.userId]);
  }

  // this is the handler server.js calls for each request
  return async function handleGoalRequest(req, res, pathname) {
    const progressAction = /^\/api\/goals\/([^/]+)\/progress$/.exec(pathname);
    const goalAction = /^\/api\/goals\/([^/]+)$/.exec(pathname);
    // let the server try its other route handlers if this isn't a goal URL
    if (pathname !== '/api/goals' && !progressAction && !goalAction) return false;

    // choose which HTTP methods are allowed for each goal URL
    const allowedMethods = pathname === '/api/goals'
      ? 'GET, POST'
      : progressAction ? 'POST' : 'DELETE';
    if (!allowedMethods.split(', ').includes(req.method)) {
      res.setHeader('Allow', allowedMethods);
      send(res, 405, { error: `Use ${allowedMethods} for this action.` });
      return true;
    }

    // pull the goal ID out of the URL and reject invalid IDs before querying the database
    const goalId = progressAction?.[1] || goalAction?.[1];
    if (goalId && !validId(goalId)) {
      send(res, 400, { error: 'Choose a valid goal.' });
      return true;
    }

    let client;
    let transaction = false;
    try {
      const user = await authenticate(req);
      if (!user || !validId(user.userId)) fail(401, 'Please log in to manage learning goals.');
      if (req.method !== 'GET' && !isProtectedWrite(req)) {
        fail(403, 'Submit this request from SkillTrade.');
      }

      if (req.method === 'GET') {
        send(res, 200, { goals: await populateGoals(pool, user) });
        return true;
      }

      client = await pool.connect();
      await client.query('BEGIN');
      transaction = true;
      let data;

      // send the request to the matching action function
      if (req.method === 'POST' && pathname === '/api/goals') {
        data = { goal: await addGoal(client, req, user) };
      } else if (progressAction) {
        data = { goal: await updateProgress(client, goalId, req, user) };
      } else {
        await deleteGoal(client, goalId, user);
        data = { message: 'Goal deleted.' };
      }

      // only keep changes if the action finished successfully
      await client.query('COMMIT');
      transaction = false;
      send(res, req.method === 'POST' && pathname === '/api/goals' ? 201 : 200, data);
    } catch (error) {
      // undo any partial write and avoid sending database details to the browser
      if (transaction && client) await client.query('ROLLBACK').catch(() => {});
      if (!error.status) console.error('Goal request failed:', error.code || 'database error');
      send(res, error.status || 503, {
        error: error.status ? error.message : 'Learning goals are temporarily unavailable. Please try again.',
      });
    } finally {
      if (client) client.release();
    }
    // true tells server.js this request was handled here
    return true;
  };
}

module.exports = { createGoalRoutes };
