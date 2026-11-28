// New bookings use separate teaching rewards and learning-only costs.
// Existing sessions without an exchange row keep their original payment terms.
function learningCost(minutes) {
  return (minutes / 60) * 30;
} // Learning costs 30 points per hour; teaching still earns 15.
async function availablePoints(client, userId) {
  const result = await client.query(
    "SELECT point_balance-skilltrade.reserved_points(user_id) AS available FROM skilltrade.users WHERE user_id=$1",
    [userId],
  );
  return Number(result.rows[0].available);
}
async function checkReturnLesson(client, userId) {
  const result = await client.query(
    `SELECT s.session_id FROM skilltrade.session_exchanges e
    JOIN skilltrade.sessions s USING(session_id) JOIN skilltrade.sessions partner ON partner.session_id=e.partner_session_id
    WHERE e.kind='swap' AND s.teacher_id=$1 AND s.status IN ('requested','confirmed','disputed') AND partner.status='completed' LIMIT 1`,
    [userId],
  );
  if (result.rows.length)
    throw Object.assign(
      new Error(
        "Finish your outstanding return lesson before requesting more learning.",
      ),
      { status: 409 },
    );
}
async function settleExchange(client, session) {
  const exchange = (
    await client.query(
      "SELECT * FROM skilltrade.session_exchanges WHERE session_id=$1",
      [session.session_id],
    )
  ).rows[0];
  if (!exchange) return false;
  if (exchange.kind === "community") return true; // Volunteer teaching never generates points.
  if (exchange.kind === "points") {
    await client.query(
      `INSERT INTO skilltrade.point_transactions(session_id,from_user_id,amount,type,idempotency_key)
      VALUES($1,$2,$3,'redemption',$4)`,
      [
        session.session_id,
        session.learner_id,
        exchange.redemption_cost,
        `learning-${session.session_id}`,
      ],
    );
  }
  await client.query(
    `INSERT INTO skilltrade.point_transactions(session_id,to_user_id,amount,type,idempotency_key)
    VALUES($1,$2,$3,'reward',$4)`,
    [
      session.session_id,
      session.teacher_id,
      session.point_cost,
      `teaching-${session.session_id}`,
    ],
  );
  return true;
}
module.exports = {
  learningCost,
  availablePoints,
  checkReturnLesson,
  settleExchange,
};
