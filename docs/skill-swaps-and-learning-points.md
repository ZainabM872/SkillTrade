# Skill swaps and learning-only bookings

## Rules

Teachers choose the duration (30–240 minutes in half-hour increments) and availability.
The teaching reward stays fixed at 15 points per hour; teachers cannot set arbitrary
prices. A learning-only session costs 30 points per hour. Thirty minutes therefore
rewards 7.5 points and costs 15 points. Two hours taught earns one hour of learning.

A swap pairs two equal-length lessons between the same people, with roles reversed.
The requester selects their own published skill, an available return time, format and
approved meeting place. Neither learner spends points. Each completed lesson earns
its teacher the fixed reward after both participants confirm finishing that lesson.
The recipient accepts both proposed lessons together, providing HTTPS links for online
lessons. A partial failure rolls back the entire swap creation or acceptance.

A points booking does not require reciprocal teaching. Its cost is reserved when the
request is saved (before acceptance), so the same balance cannot be promised twice.
The points page and navigation show the available balance excluding reservations.
After both completion confirmations, the learner spends the reserved cost and the
teacher receives the smaller teaching reward. These are separate ledger entries:
for one hour, 30 points are spent and 15 awarded; the remaining 15 leave circulation.

Existing bookings without a `session_exchanges` row retain their original agreed
prices and learner-to-teacher transfers. Existing balances and grants are preserved.
New signups receive a single 15-point welcome grant through the ledger, enough for a
30-minute points lesson. Account creation, the grant, and initial login share one
transaction. Signing in again or retrying the same email does not issue another grant.
Existing accounts keep their balances. This is per-account credit, not proof of one
account per person.

## Cancellations and attendance

- Cancelling an unstarted swap cancels both lessons. A return lesson cannot simply
  be cancelled after the other lesson has been delivered.
- Swaps cannot be independently rescheduled. Cancel an unstarted swap and propose
  both times again; use support for a swap already underway.
- A user who received a lesson but still owes its return lesson must finish that
  obligation before requesting additional learning. Both linked lessons stay visible.
- Cancelling an uncompleted points booking releases its reservation without a ledger
  charge. An expired, never-accepted request can also be cancelled to release points.
- Attendance disputes pause completion; disputed points bookings keep their reservation
  until review. Staff-confirmed no-shows award no points and release the reservation.
  An uncompleted, undisputed return lesson is also cancelled when staff close a missed
  swap. Already completed teaching is not silently reversed.
- A user can earn only once per completed lesson. Database uniqueness and locks protect
  repeated or concurrent confirmations and requests. Rating does not affect points.

## Implementation boundaries

`api/exchanges/booking.js` validates the reciprocal offer and accepts the pair.
`helpers.js` holds the learning price, available balance, return obligation and settlement.
The existing booking, completion, attendance and moderator routes remain the entry points.
Shared account, discovery and session screens receive only the exchange fields/copy needed
for those flows. Authentication, listing publication, search and rating logic are unchanged.

## Migration and local review

`api/exchanges/schema.sql` creates one additive table, adds reward/redemption ledger kinds,
and replaces the ledger function to honor reservations. It also checks reciprocal lessons
and freezes agreed exchange terms. The fresh database schema includes the same definitions.
The migration does not reprice historical bookings, edit balances or seed shared records.

Applied to the shared Azure database on November 27, 2026 after a verified full custom
backup and a twice-applied rehearsal on a restored copy. The migration preserved all existing
users, ledger records, bookings, listings, attendance, reports and staff actions. Reliability
and balance-audit views retained their definitions, identities and permissions; the ledger
function retained its identity, owner and permissions. Existing bookings received no exchange
rows or reservations, and the point-balance audit reported zero discrepancies.

The full authenticated swap/points flow passed in a disposable database on the same Azure
server, including concurrent reservations, cancellations, expired requests, no-show review,
separate rewards/redemptions, repeated confirmations and fractional rewards. A separate Azure
integration run verified the original payment flow, decimal amounts, saved reviews and rollback
protection. Both temporary databases were removed; no demo users or bookings were added to the
shared database. Connections used certificate and hostname verification.

The current browser preview still uses a separate local `skilltrade_exchanges_test_<digits>`
database. Applying the Azure migration does not deploy the application code or restart shared
services. Update the API and frontend together when deploying. Do not rerun the full schema or
seed on an existing shared database.

## Verification

The dedicated PostgreSQL integration test creates its own zero-balance participants and
exercises real login cookies, swap creation/acceptance, refresh reads, equal-duration and
ownership checks, no overlapping lessons, cancellation, return obligations, separate
rewards/redemptions, half-point rewards, reservations, concurrent booking attempts,
no-show moderation and the ledger balance audit. It also applies the migration twice.
Existing booking, historical payment and attendance integration suites continue to pass.
Frontend tests cover exchange choices and incomplete return-lesson forms.

Current rate-change verification covers 30/60/90-minute prices, saved 60-point bookings
through migration, rescheduling and completion, duplicate settlement, concurrent reservations,
community sessions, cancellation, no-show review, and unchanged 15-point teaching rewards.
The outdated login-response assertion now checks identity at login and balance on `/api/auth/me`.

## Updated learning rate

Apply `api/exchanges/learning-rate.sql` after the community migration on existing databases.
It changes validation for new bookings only. Fresh installations include it in `database/schema.sql`.
Existing bookings retain their saved redemption cost, including when rescheduled.
New 30-, 60-, and 90-minute points lessons cost 15, 30, and 45 points respectively.
Teaching rewards remain 7.5, 15, and 22.5 points for those durations.
