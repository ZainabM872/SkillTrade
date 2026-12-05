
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

  // load each goal with its completed learner sessions and selected listings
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
    const goalIds = result.rows.map((goal) => goal.goal_id);
    const listingsByGoal = new Map(
      goalIds.map((goalId) => [String(goalId), []])
    );

    if (goalIds.length > 0) {
      const listingResult = await db.query(`SELECT gl.goal_id, l.listing_id, l.title
        FROM skilltrade.learning_goal_listings gl
        JOIN skilltrade.skill_listings l ON l.listing_id = gl.listing_id
        WHERE gl.goal_id = ANY($1::bigint[])
        ORDER BY gl.goal_id, l.title, l.listing_id`, [goalIds]);
      for (const listing of listingResult.rows) {
        listingsByGoal.get(String(listing.goal_id)).push({
          listing_id: listing.listing_id,
          title: listing.title,
        });
      }
    }

    return result.rows.map((goal) => {
      const completed = Number(goal.completed_sessions);
      const target = Number(goal.target_sessions);

      return {
        ...goal,
        listings: listingsByGoal.get(String(goal.goal_id)),
        progress_percent: Math.min(100, Math.floor((completed / target) * 100)),
        status: goal.status === 'archived'
          ? 'archived'
          : completed >= target ? 'completed' : 'active',
      };
    });
  }

  async function populateLearningListings(db, user) {
    const result = await db.query(`SELECT l.listing_id, l.title, u.name AS teacher_name, c.name AS category
      FROM skilltrade.skill_listings l
      JOIN skilltrade.users u ON u.user_id = l.teacher_id
      JOIN skilltrade.categories c ON c.category_id = l.category_id
      WHERE l.status = 'active'
        AND u.account_status = 'active'
        AND l.teacher_id <> $1
      ORDER BY l.listing_id`, [user.userId]);
    return result.rows;
  }

  async function readGoalInput(req) {
    const body = await readBody(req, ['title', 'targetSessions', 'listingIds']);
    if (typeof body.title !== 'string' || !body.title.trim() || body.title.trim().length > 160) {
      fail(400, 'Enter a goal title between 1 and 160 characters.');
    }
    if (!Number.isSafeInteger(body.targetSessions)
      || body.targetSessions < 1 || body.targetSessions > 2147483647) {
      fail(400, 'Choose a whole-number session target greater than zero.');
    }
    if (!Array.isArray(body.listingIds) || body.listingIds.length === 0
      || body.listingIds.some(id => !validId(id))
      || new Set(body.listingIds).size !== body.listingIds.length) {
      fail(400, 'Choose one or more active listings for this goal.');
    }

    return {
      title: body.title.trim(),
      targetSessions: body.targetSessions,
      listingIds: body.listingIds,
    };
  }

  async function validateSelectedListings(client, listingIds, user) {
    const activeListings = await client.query(`SELECT l.listing_id
      FROM skilltrade.skill_listings l
      JOIN skilltrade.users teacher ON teacher.user_id=l.teacher_id
      WHERE l.listing_id=ANY($1::bigint[]) AND l.status='active'
        AND teacher.account_status='active'
        AND l.teacher_id <> $2
      FOR SHARE OF l`, [listingIds, user.userId]);
    if (activeListings.rows.length !== listingIds.length) {
      fail(400, 'Choose active listings owned by someone else.');
    }
  }

  async function replaceGoalListings(client, goalId, listingIds) {
    await client.query(
      'DELETE FROM skilltrade.learning_goal_listings WHERE goal_id=$1',
      [goalId]
    );
    await client.query(`INSERT INTO skilltrade.learning_goal_listings (goal_id, listing_id)
      SELECT $1, listing_id FROM unnest($2::bigint[]) AS selected(listing_id)`,
    [goalId, listingIds]);
  }

  // create a goal and link its selected active listings in the same transaction
  async function addGoal(client, req, user) {
    const goal = await readGoalInput(req);
    await validateSelectedListings(client, goal.listingIds, user);

    const created = await client.query(`INSERT INTO skilltrade.learning_goals
        (user_id, title, target_sessions)
      VALUES ($1, $2, $3)
      RETURNING goal_id`,
    [user.userId, goal.title, goal.targetSessions]);

    const goalId = created.rows[0].goal_id;
    await replaceGoalListings(client, goalId, goal.listingIds);

    return (await populateGoals(client, user))
      .find(savedGoal => savedGoal.goal_id === goalId);
  }

  async function updateGoal(client, req, goalId, user) {
    const goal = await readGoalInput(req);
    const found = await client.query(`SELECT goal_id FROM skilltrade.learning_goals
      WHERE goal_id=$1 AND user_id=$2 FOR UPDATE`, [goalId, user.userId]);
    if (!found.rows.length) fail(404, 'Goal not found.');

    await validateSelectedListings(client, goal.listingIds, user);
    await client.query(`UPDATE skilltrade.learning_goals
      SET title=$3, target_sessions=$4
      WHERE goal_id=$1 AND user_id=$2`,
    [goalId, user.userId, goal.title, goal.targetSessions]);
    await replaceGoalListings(client, goalId, goal.listingIds);

    return (await populateGoals(client, user))
      .find(savedGoal => String(savedGoal.goal_id) === String(goalId));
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
    const goalListingsPath = pathname === '/api/goals/listings';
    const goalAction = goalListingsPath ? null : /^\/api\/goals\/([^/]+)$/.exec(pathname);
    // let the server try its other route handlers if this isn't a goal URL
    if (pathname !== '/api/goals' && !goalAction && !goalListingsPath) return false;

    // choose which HTTP methods are allowed for each goal URL
    const allowedMethods = goalListingsPath
      ? 'GET'
      : pathname === '/api/goals' ? 'GET, POST' : 'DELETE, PATCH';
    if (!allowedMethods.split(', ').includes(req.method)) {
      res.setHeader('Allow', allowedMethods);
      send(res, 405, { error: `Use ${allowedMethods} for this action.` });
      return true;
    }

    // pull the goal ID out of the URL and reject invalid IDs before querying the database
    const goalId = goalAction?.[1];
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
        if (goalListingsPath) {
          send(res, 200, await populateLearningListings(pool, user));
        } else {
          send(res, 200, { goals: await populateGoals(pool, user) });
        }
        return true;
      }

      client = await pool.connect();
      await client.query('BEGIN');
      transaction = true;
      let data;

      // send the request to the matching action function
      if (req.method === 'POST' && pathname === '/api/goals') {
        data = { goal: await addGoal(client, req, user) };
      } else if (req.method === 'PATCH') {
        data = { goal: await updateGoal(client, req, goalId, user) };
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
