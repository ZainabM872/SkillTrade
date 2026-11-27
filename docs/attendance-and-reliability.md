# Saved attendance and reliability

## User flow

Open a saved session, then choose **Attendance details** (or **I've arrived**).
`/arrived?sessionId=<real database ID>` loads the participants and meeting details
from the authenticated account's saved booking. Refreshing keeps the same session.
The old unbound design previews are separate and never create attendance records.

- **Mark my arrival** saves only the signed-in participant's server timestamp.
  It opens 30 minutes before the scheduled start and closes at the scheduled end.
  Repeated clicks preserve the first timestamp.
- **We found each other** saves that participant's meetup confirmation separately
  in `attendance.met_at`. It does not count as confirmation of finishing.
- **Go to session completion** retains the real session ID and uses the existing
  two-person completion/payment endpoint. There is no new payment path.
- **Report a missed session** becomes available after the scheduled end. A reason
  is required. The session becomes disputed and payment/completion pause. The
  report does not automatically change attendance outcomes or reliability.
- The partner can submit their own concern. Repeated submissions by the same
  participant do not create duplicate open reports. Staff see both concerns.

## Moderator flow

Attendance concerns appear in the existing Moderation queue with recorded arrival
and meetup times. Staff can confirm the reported partner's no-show, establish that
both people attended, or dismiss the concern. A reason and confirmation are required.
Staff cannot decide a report about their own session.

A confirmed no-show records the reporter as attended and the reported partner as a
no-show, closes the session as cancelled and transfers no points. A dismissed report
or a finding that both attended reopens normal completion; both participants still
need to finish the existing confirmation flow before any payment happens. Closing
one attendance decision closes the related open attendance reports for that session.
The decision and reason are saved in the existing staff audit history, in the same
transaction as the attendance changes. An audit failure rolls the decision back.

## Reliability

Reliability = attended / (attended + confirmed no-shows), displayed as a percentage.
No recorded outcomes means no score yet; it does not mean 100% reliable.

The `user_reliability` view counts attended outcomes from completed sessions and
confirmed attendance/no-show outcomes on missed, closed sessions. Arrival timestamps,
one-sided completion confirmations and unresolved disputes do not count. Cancelling
an ordinary booking does not create a no-show penalty.

Explore, Profile and saved session details read this calculated data. Public displays
respect the existing `settings.show_reliability` field. Reliability remains separate
from the saved star-rating average.

## Focused database migration

New databases include these changes in `database/schema.sql`. Existing databases need
`api/attendance/schema.sql`, applied explicitly after a backup. It adds only nullable
`attendance.met_at` and replaces the reliability view without changing its column
names/types or existing attendance rows. The view identity and access stay intact.

Applied to the shared Azure database on November 27, 2026 after a verified full
backup and a rehearsal against a restored copy. Running the migration twice in the
rehearsal preserved existing records and the reliability view identity/permissions.
The shared migration preserved users, bookings, listings, attendance, reports, staff
audit records and point transactions; the balance audit had zero discrepancies.
Do not rerun the full schema or seed over shared records.

The full authenticated attendance API flow also passed against a disposable database
on the same Azure server: saved arrivals and meetup confirmations, reload reads,
report review, reliability outcomes, permissions, rollback and payment protection.
The disposable database was removed afterward; no demo records were added to the
shared database. The updated attendance application code remains local and uncommitted;
applying this migration does not deploy that code or restart the shared application.

## Implementation and checks

- `api/attendance/routes.js`: participant-only GET attendance, POST arrival, POST
  meetup, POST no-show; staff helpers used by the existing report decisions.
- `webui/src/pages/attendance.js`: saved arrival and reporting screen. The Arrived
  route opens it when a real session ID is present.
- New attendance tests use only `skilltrade_attendance_test_<digits>` databases.
  They cover refresh persistence, time windows, IDs and permissions, duplicate
  reports, audit rollback, a completion/report race, staff self-review prevention,
  no payment on no-shows and successful normal completion after report review.

A separate local preview is available at http://127.0.0.1:18894/login. Test accounts
are sam@example.com, alex@example.com and morgan@example.com (moderator), with
password Attendance-Preview-2026!. These credentials belong only to its isolated
local test database; they are not Azure credentials.
