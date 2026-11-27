// Teaching rewards use 30-minute increments, at 15 points per hour.
// Learning-only prices are separate (see exchanges/helpers.js).
function pointCost(durationMinutes) {
  if (!Number.isInteger(durationMinutes) || durationMinutes < 30 || durationMinutes > 240 || durationMinutes % 30 !== 0) {
    throw Object.assign(new Error('Choose a session length from 30 to 240 minutes in 30-minute increments.'), { status: 400 });
  }
  return durationMinutes / 4;
}
module.exports = { pointCost };
