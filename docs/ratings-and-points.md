# Ratings and skill points

## What is connected

- `/skill-points` shows the authenticated account's PostgreSQL balance, latest 100 ledger entries, and latest 100 confirmed/completed sessions.
- `/session-started?sessionId=<database ID>` opens completion for that real session. Router state can instead contain `sessionId` or `session.session_id`. Example or listing IDs are never converted into payment IDs. Without an ID, the page offers the saved-session list.
- Both participants confirm after the scheduled end. Each confirms the other person's attendance using the existing attendance fields. One confirmation saves a waiting state and transfers nothing.
- The second confirmation completes the session and transfers its agreed `sessions.point_cost` from learner to teacher, in the same database transaction. The existing ledger trigger updates both balances.
- Duplicate clicks, concurrent confirmations, or revisiting a paid session cannot pay again. Existing paid sessions are recognized regardless of the historical idempotency key.
- Requested, cancelled, disputed, future, inaccessible, no-show, inactive-account, and insufficient-balance cases cannot settle through this endpoint.
- Completed-session ratings retain their existing authenticated GET/PUT endpoints. Edits update one review and do not transfer or grant points.
- The shared header, older custom balance labels, and profile read real account data. Profile ratings and Explore teacher averages exclude hidden reviews. Fake fixed ratings were removed from the static Home and skill-detail samples rather than attaching those examples to an unrelated real teacher.
- Account summaries refresh on navigation, window focus, successful rating saves, and point confirmation. Refresh status reloads another participant's changes.

## Backend files

`api/points/routes.js` handles GET `/api/points`, GET `/api/point-sessions`, and POST `/api/point-sessions/:id/confirm`. The confirmation JSON is exactly `{ "confirmed": true }`. Account IDs, costs, directions, and completion status come from PostgreSQL.

Rows are locked in a consistent account order before locking a session. The existing payment check runs under that session lock. Do not replace the ledger INSERT with `ON CONFLICT DO NOTHING`: its BEFORE INSERT trigger can modify balances before a conflicting row is skipped. A plain INSERT inside the transaction ensures any failure rolls back balances, attendance, and completion together.

## Decimal points

A half-hour session can cost 7.5 points. New databases use NUMERIC(12,1) for balances and ledger amounts in `database/schema.sql`.

For an existing database, `api/points/decimal-points.sql` is the explicit migration. It preserves balances and ledger records, and restores the dependent audit view, its grants, and its owner. Back up the database schema first and run the migration as its owner/administrator. It is not automatically run during application startup. No Azure schema or records were changed during this development task.

## Integration with teammates

Booking creation, acceptance, cancellation, rescheduling, Sessions and session details now persist/read real `skilltrade.sessions` records and pass `session_id` to `/session-started?sessionId=...`, `/rate-session?sessionId=...`, or link to `/skill-points`. The new completion endpoint is the single settlement path. Do not add a second charge during booking, ratings, or a separate completion callback.

Account creation owns starting credits. This module reads existing grants and does not invent a bonus policy or expose a public mint-points endpoint. Cancellation/refund rules are not introduced here. Existing ledger reversal support is unchanged.

Most teammate-owned pages have only a small balance-display binding replacing an example 120/150 value. Existing page structure and their other features are preserved. Merge these bindings carefully with any unpublished teammate changes when GitLab becomes available.

The uncommitted community/moderator/admin module is separate from this module. Both are registered in the shared server and application router; neither has been committed or pushed.

## Checks

`npm test --prefix api` runs the authentication, rating, community, and points permission tests. The standalone PostgreSQL integration test requires POINTS_TEST_DATABASE matching `skilltrade_points_test_<digits>` and only runs against disposable local fixture data.

The PostgreSQL test verifies migration preservation, two-party completion, decimal transfers, concurrent repeats, insufficient funds, future sessions, no-shows, rollback after payment failure, balances/history, average-rating updates, hidden-review exclusion, and no new payment when editing ratings.

Frontend tests cover real decimal balances, no premature completion, failed payment feedback, settled-session rating links, passing real session IDs, and existing login, ratings, community, and FAQ behavior. The production build was also checked.

A separate browser preview at `http://127.0.0.1:18884` uses a disposable local test database. Its test accounts are alex@example.com and sam@example.com with password Points-Preview-2026!. These credentials apply only to that preview, not Azure. Using 127.0.0.1 keeps its login cookies separate from localhost:3000.

## Enforced hourly rate and real bookings

New listings and bookings cost 15 points per hour (30/60/90 minutes = 7.5/15/22.5 points). The API ignores a submitted listing price, and a database trigger enforces the same rate on listing inserts and price/duration edits. Booking does not accept a client price or teacher ID. Historical session agreements are preserved. An older listing with a mismatched price cannot receive new bookings until explicitly updated.

`api/bookings/routes.js` owns saved availability, booking requests, participant-only session reads, acceptance, rescheduling and cancellation. Saved weekly listing availability and dated availability are combined in the teacher's timezone. Busy intervals and both participants' requested/confirmed sessions prevent overlaps. Account rows are locked in a consistent order before creating or changing requests. Online acceptance requires an HTTPS meeting link; in-person requests require a listing-approved location. Rescheduling preserves the session ID and requires the other participant to accept. Cancellation charges nothing. Completion remains the only payment path.

For an existing database, review/apply `api/bookings/schema.sql`, `api/points/decimal-points.sql`, and `api/points/hourly-rate.sql` as explicit migrations before running the updated app. These were tested on disposable databases, not applied to shared Azure. Never rerun the full schema/seed against an existing database. The rate migration does not silently reprice existing listings or agreed sessions.

Booking integration tests use BOOKING_TEST_DATABASE matching `skilltrade_bookings_test_<digits>`. They exercise actual PostgreSQL booking IDs, stale slots, participant permissions, teacher acceptance, counterparty acceptance after rescheduling, completion, exactly-once fractional payments, review edits and cancellation of hidden offers. Time is advanced only in the disposable test fixture.

## Existing bookings and Azure decimal support (November 27, 2026)

A saved booking keeps its agreed cost, duration and format when the teacher later edits the listing. The session's saved start/end times already record its duration, so no new columns are needed. New bookings still match the current listing. Rescheduling can move a booking without changing its agreed duration, and the existing double-booking and participant checks stay in place.

For an existing database, the focused migrations are:

1. `api/points/decimal-points.sql`: preserve existing values while converting balances, ledger amounts, listing costs and session costs to decimal types. All four must support 7.5; changing just balances and transfers is not enough. The audit view's owner and permissions are restored.
2. `api/bookings/preserve-booking-terms.sql`: replace only `validate_session()` so status changes do not revalidate a saved agreement against a later listing edit. The existing function identity, trigger and permissions are preserved.
3. `api/points/hourly-rate.sql`: enforce 15 points per hour for new or explicitly repriced listings. Historical listings and session prices are not rewritten.

Back up the database first. Do not rerun the full schema or seed. These changes were rehearsed against a disposable restored Azure backup, including a 7.5-point payment and rating after a listing edit. Verification compares saved user, ledger, session and listing records before and after migration, checks the audit view's access, and requires zero balance/ledger discrepancies. No test bookings or payments are created in the shared database.

The regression test also confirms that an existing booking cannot silently change its cost or duration, repeat confirmation cannot pay twice, and the precision migration can run again after the hourly-rate trigger exists.
