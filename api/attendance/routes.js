const validId = (value) =>
  typeof value === "string" &&
  /^[1-9]\d{0,18}$/.test(value) &&
  BigInt(value) <= 9223372036854775807n;
const fail = (status, message) => {
  throw Object.assign(new Error(message), { status });
};
const ATTENDANCE_PREFIX = "Attendance: ";
async function readBody(req, fields) {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (Buffer.byteLength(raw) > 5000) fail(413, "Request is too large.");
  }
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    fail(400, "Send valid attendance details.");
  }
  if (
    !body ||
    Array.isArray(body) ||
    typeof body !== "object" ||
    Object.keys(body).some((key) => !fields.includes(key))
  )
    fail(400, "Unsupported attendance fields.");
  return body;
}
// Use the same account-then-session lock order as booking and point settlement.
async function lockParticipants(client, session) {
  await client.query(
    "SELECT user_id FROM skilltrade.users WHERE user_id IN ($1,$2) ORDER BY user_id FOR UPDATE",
    [session.teacher_id, session.learner_id],
  );
  return (
    await client.query(
      "SELECT *,now()>=start_time-interval '30 minutes' AND now()<=end_time AS arrival_open,end_time<=now() AS ended FROM skilltrade.sessions WHERE session_id=$1 FOR UPDATE",
      [session.session_id],
    )
  ).rows[0];
}
function createAttendanceRoutes({ pool, authenticate, isProtectedWrite }) {
  return async function handleAttendance(req, res, pathname) {
    const match =
      /^\/api\/sessions\/([^/]+)\/attendance(?:\/(arrival|meetup|no-show))?$/.exec(
        pathname,
      );
    if (!match) return false;
    const action = match[2],
      method = action ? "POST" : "GET";
    const send = (status, data) => {
      res.writeHead(status, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      });
      res.end(JSON.stringify(data));
    };
    if (req.method !== method) {
      res.setHeader("Allow", method);
      send(405, { error: `Use ${method} for attendance.` });
      return true;
    }
    let client,
      transaction = false;
    try {
      const user = await authenticate(req);
      if (!user || !validId(user.userId))
        fail(401, "Please log in to view attendance.");
      const id = match[1];
      if (!validId(id)) fail(400, "A saved session ID is required.");
      if (action && !isProtectedWrite(req))
        fail(403, "Submit attendance through SkillTrade.");
      const body = action
        ? await readBody(req, action === "no-show" ? ["reason"] : [])
        : null;
      client = await pool.connect();
      await client.query(
        action ? "BEGIN" : "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY",
      );
      transaction = true;
      let session = (
        await client.query(
          `SELECT s.*,l.title,teacher.name teacher_name,learner.name learner_name,
        place.location_name,coalesce(s.meeting_instructions,place.meeting_instructions) instructions,
        now()>=s.start_time-interval '30 minutes' AND now()<=s.end_time AS arrival_open,s.end_time<=now() AS ended
        FROM skilltrade.sessions s JOIN skilltrade.skill_listings l ON l.listing_id=s.listing_id
        JOIN skilltrade.users teacher ON teacher.user_id=s.teacher_id JOIN skilltrade.users learner ON learner.user_id=s.learner_id
        LEFT JOIN skilltrade.locations place ON place.location_id=s.location_id
        WHERE s.session_id=$1 AND (s.teacher_id=$2 OR s.learner_id=$2)`,
          [id, user.userId],
        )
      ).rows[0];
      if (!session) fail(404, "Session not found for your account.");
      let message;
      if (action) {
        session = { ...session, ...(await lockParticipants(client, session)) };
        if (action === "no-show") {
          const reason =
            typeof body.reason === "string" ? body.reason.trim() : "";
          if (reason.length < 5 || reason.length > 1000)
            fail(400, "Explain the concern in 5 to 1000 characters.");
          if (!session.ended)
            fail(
              409,
              "Wait until the scheduled end before reporting a missed session.",
            );
          if (!["confirmed", "disputed"].includes(session.status))
            fail(409, "Only an uncompleted confirmed session can be reported.");
          if (
            (
              await client.query(
                "SELECT 1 FROM skilltrade.point_transactions WHERE session_id=$1 AND type IN ('session','reward')",
                [id],
              )
            ).rows.length
          )
            fail(409, "This session has already been paid. Contact support.");
          const existing = await client.query(
            "SELECT report_id FROM skilltrade.reports WHERE session_id=$1 AND reporter_id=$2 AND reason LIKE 'Attendance: %' AND status IN ('open','reviewing','escalated')",
            [id, user.userId],
          );
          if (!existing.rows.length)
            await client.query(
              "INSERT INTO skilltrade.reports(session_id,reporter_id,reason) VALUES($1,$2,$3)",
              [id, user.userId, ATTENDANCE_PREFIX + reason],
            );
          await client.query(
            "UPDATE skilltrade.sessions SET status='disputed' WHERE session_id=$1",
            [id],
          );
          session.status = "disputed";
          message =
            "Your attendance concern is saved for moderator review. No points have moved and no reliability penalty has been applied.";
        } else {
          if (session.status !== "confirmed" || !session.arrival_open)
            fail(
              409,
              "Arrival is available from 30 minutes before the session until its scheduled end.",
            );
          if (action === "meetup") {
            const own = (
              await client.query(
                "SELECT arrived_at FROM skilltrade.attendance WHERE session_id=$1 AND user_id=$2",
                [id, user.userId],
              )
            ).rows[0];
            if (!own?.arrived_at) fail(409, "Mark your own arrival first.");
            await client.query(
              "UPDATE skilltrade.attendance SET met_at=coalesce(met_at,now()) WHERE session_id=$1 AND user_id=$2",
              [id, user.userId],
            );
            message =
              "Your meetup confirmation is saved. Complete the attendance steps after the session ends.";
          } else {
            await client.query(
              `INSERT INTO skilltrade.attendance(session_id,user_id,arrived_at) VALUES($1,$2,now())
              ON CONFLICT(session_id,user_id) DO UPDATE SET arrived_at=coalesce(attendance.arrived_at,EXCLUDED.arrived_at)`,
              [id, user.userId],
            );
            message =
              "Your arrival is saved. Your partner can see it after refreshing.";
          }
        }
      }
      const rows = (
        await client.query(
          "SELECT user_id,status,arrived_at,met_at,confirmed_by,confirmed_at FROM skilltrade.attendance WHERE session_id=$1",
          [id],
        )
      ).rows;
      const partnerId =
        String(session.teacher_id) === user.userId
          ? session.learner_id
          : session.teacher_id;
      const data = {
        session: {
          ...session,
          your_role:
            String(session.teacher_id) === user.userId ? "teacher" : "learner",
        },
        own: rows.find((row) => String(row.user_id) === user.userId) || null,
        partner:
          rows.find((row) => String(row.user_id) === String(partnerId)) || null,
        message,
      };
      await client.query("COMMIT");
      transaction = false;
      send(200, data);
    } catch (error) {
      if (transaction) await client.query("ROLLBACK").catch(() => {});
      if (!error.status)
        console.error("Attendance failed:", error.code || "database error");
      send(error.status || 503, {
        error: error.status
          ? error.message
          : "Could not load or save attendance. Please try again.",
      });
    } finally {
      if (client) client.release();
    }
    return true;
  };
}
async function prepareAttendanceReview(client, report, actorId) {
  const session = (
    await client.query(
      "SELECT * FROM skilltrade.sessions WHERE session_id=$1",
      [report.session_id],
    )
  ).rows[0];
  if (!session) fail(404, "Session not found.");
  if (
    [String(session.teacher_id), String(session.learner_id)].includes(actorId)
  )
    fail(403, "Another moderator must review your own session.");
  await lockParticipants(client, session);
}
// Staff decisions use existing reports and audit history; no automatic penalties.
async function resolveAttendanceReport(client, report, action) {
  const initial = (
    await client.query(
      "SELECT * FROM skilltrade.sessions WHERE session_id=$1",
      [report.session_id],
    )
  ).rows[0];
  if (!initial) fail(404, "Session not found.");
  const session = await lockParticipants(client, initial);
  if (
    session.status !== "disputed" ||
    (
      await client.query(
        "SELECT 1 FROM skilltrade.point_transactions WHERE session_id=$1 AND type IN ('session','reward')",
        [session.session_id],
      )
    ).rows.length
  )
    fail(409, "This session is no longer awaiting an attendance decision.");
  if (!["no_show", "both_attended", "dismiss"].includes(action))
    fail(400, "Choose an attendance outcome before closing this report.");
  if (action === "no_show") {
    if (
      ![String(session.teacher_id), String(session.learner_id)].includes(
        String(report.reporter_id),
      )
    )
      fail(409, "The reporter must be a participant.");
    const partner =
      String(report.reporter_id) === String(session.teacher_id)
        ? session.learner_id
        : session.teacher_id;
    for (const [person, status] of [
      [report.reporter_id, "attended"],
      [partner, "no_show"],
    ]) {
      await client.query(
        `INSERT INTO skilltrade.attendance(session_id,user_id,status,confirmed_at) VALUES($1,$2,$3,now())
        ON CONFLICT(session_id,user_id) DO UPDATE SET status=EXCLUDED.status,confirmed_by=NULL,confirmed_at=now()`,
        [session.session_id, person, status],
      );
    }
    await client.query(
      "UPDATE skilltrade.sessions SET status='cancelled' WHERE session_id=$1",
      [session.session_id],
    );
    // An uncompleted return lesson is no longer owed after staff close a missed swap.
    await client.query(`UPDATE skilltrade.sessions SET status='cancelled'
      WHERE session_id=(SELECT partner_session_id FROM skilltrade.session_exchanges WHERE session_id=$1 AND kind='swap')
      AND status IN ('requested','confirmed')`, [session.session_id]);
  } else {
    // Restore the completion flow. Both participants must still confirm finishing;
    // a moderator's decision is never a second path that charges points.
    await client.query(
      "UPDATE skilltrade.sessions SET status='confirmed' WHERE session_id=$1",
      [session.session_id],
    );
  }
}
module.exports = {
  createAttendanceRoutes,
  prepareAttendanceReview,
  resolveAttendanceReport,
  ATTENDANCE_PREFIX,
};
