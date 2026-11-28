function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}
function meetingLink(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.href.length > 2000) throw Error();
    return url.href;
  } catch {
    fail(400, "Provide an HTTPS meeting link for each online swap lesson.");
  }
}
async function prepareReturnLesson(
  client,
  details,
  first,
  userId,
  firstStart,
  slotsFor,
  listingInfo,
) {
  if (
    !details ||
    typeof details !== "object" ||
    Array.isArray(details) ||
    Object.keys(details).some(
      (key) => !["listingId", "startTime", "mode", "locationId"].includes(key),
    )
  )
    fail(
      400,
      "Choose the skill, time and meeting details you will teach in return.",
    );
  if (!/^[1-9]\d{0,18}$/.test(String(details.listingId || "")))
    fail(400, "Choose one of your published skills.");
  const listing = await listingInfo(client, String(details.listingId));
  if (String(listing.teacher_id) !== userId)
    fail(403, "The return lesson must be one of your own published skills.");
  if (listing.is_community) fail(400,"Free community sessions cannot be used as a return lesson.");
  if (listing.duration_minutes !== first.duration_minutes)
    fail(400, "Both swap lessons must have the same duration.");
  if (
    !["online", "in_person"].includes(details.mode) ||
    !["both", details.mode].includes(listing.session_mode)
  )
    fail(400, "Choose an offered return lesson format.");
  if (
    typeof details.startTime !== "string" ||
    !/(Z|[+-]\d{2}:\d{2})$/.test(details.startTime) ||
    !Number.isFinite(Date.parse(details.startTime))
  )
    fail(400, "Choose an available return lesson time.");
  const start = new Date(details.startTime).toISOString();
  if (
    Math.abs(new Date(start) - new Date(firstStart)) <
    listing.duration_minutes * 60000
  )
    fail(409, "The two swap lessons cannot overlap.");
  let locationId = null,
    instructions = null;
  if (details.mode === "in_person") {
    const place = (
      await client.query(
        `SELECT p.location_id,p.meeting_instructions FROM skilltrade.locations p JOIN skilltrade.listing_locations ll USING(location_id)
      WHERE ll.listing_id=$1 AND p.location_id=$2`,
        [
          listing.listing_id,
          /^[1-9]\d{0,18}$/.test(String(details.locationId || ""))
            ? details.locationId
            : null,
        ],
      )
    ).rows[0];
    if (!place) fail(400, "Choose an approved return lesson meeting place.");
    locationId = place.location_id;
    instructions = place.meeting_instructions;
  }
  const date = (
    await client.query(
      "SELECT ($1::timestamptz AT TIME ZONE $2)::date::text AS date",
      [start, listing.timezone],
    )
  ).rows[0].date;
  const slots = await slotsFor(client, listing, String(first.teacher_id), date);
  if (!slots.some((slot) => new Date(slot.start_time).toISOString() === start))
    fail(409, "The return lesson time is no longer available.");
  await client.query(
    "SELECT listing_id FROM skilltrade.skill_listings WHERE listing_id=$1 FOR SHARE",
    [listing.listing_id],
  );
  return { listing, start, mode: details.mode, locationId, instructions };
}
async function acceptSwap(client, first, exchange, userId, body) {
  if (String(exchange.requested_by) === userId)
    fail(403, "The other participant must accept both swap lessons.");
  const partner = (
    await client.query(
      "SELECT *,start_time>now() AS future FROM skilltrade.sessions WHERE session_id=$1 FOR UPDATE",
      [exchange.partner_session_id],
    )
  ).rows[0];
  if (
    !partner ||
    !partner.future ||
    !["requested", "confirmed"].includes(partner.status)
  )
    fail(409, "The linked lesson is no longer available.");
  for (const [session, provided] of [
    [first, body.meetingLink],
    [partner, body.partnerMeetingLink],
  ]) {
    const link =
      session.mode === "online"
        ? meetingLink(provided || session.meeting_link)
        : null;
    const conflict = await client.query(
      `SELECT session_id FROM skilltrade.sessions WHERE session_id NOT IN ($1,$2)
      AND status IN ('requested','confirmed') AND (teacher_id IN ($3,$4) OR learner_id IN ($3,$4))
      AND tstzrange(start_time,end_time) && tstzrange($5,$6)`,
      [
        first.session_id,
        partner.session_id,
        first.teacher_id,
        first.learner_id,
        session.start_time,
        session.end_time,
      ],
    );
    const busy = await client.query(
      `SELECT slot_id FROM skilltrade.availability_intervals WHERE user_id IN ($1,$2) AND kind='busy'
      AND tstzrange(start_time,end_time) && tstzrange($3,$4)`,
      [
        first.teacher_id,
        first.learner_id,
        session.start_time,
        session.end_time,
      ],
    );
    if (conflict.rows.length || busy.rows.length)
      fail(409, "A participant is no longer available for both swap lessons.");
    await client.query(
      "UPDATE skilltrade.sessions SET status='confirmed',meeting_link=$1 WHERE session_id=$2",
      [link, session.session_id],
    );
  }
}
module.exports = { prepareReturnLesson, acceptSwap };
