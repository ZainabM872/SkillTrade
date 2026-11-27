# Community roles and tools

These pages use the existing cookie login and the existing PostgreSQL tables. No new schema, sample shared accounts, or Azure changes are required.

## Pages

- `/community`: any active signed-in account can report an existing listing or review and see its own reports.
- `/moderation`: moderators and administrators can see the report queue, dismiss or resolve reports, and hide reported listings or reviews.
- `/administration`: platform administrators can change another account's role, restrict it, or reactivate it.

Moderator and administrator logins open their respective workspaces. Other accounts continue to the existing homepage. The shared navigation includes a Community link. These tools do not change the booking, availability, points, profile, or ratings interfaces.

## Permissions and data

- Database roles remain `student` (displayed as User), `moderator`, and `admin`.
- Role checks happen on the server using the verified login, including a database recheck during a write. Hiding controls in React is only for usability.
- Reporters and staff actors come from the authenticated session, never from request JSON.
- Writes require the existing `X-SkillTrade-Request: 1` header and same-origin cookies.
- Each moderation decision updates the report and its actual content in one transaction, alongside the audit record. Failed audits roll back all changes.
- Closing an already closed report returns a conflict. Duplicate open reports from the same user for the same content also return a conflict.
- Administrators cannot edit their own access. Account management is serialized and protects the last active administrator. Changing an account's role or status revokes its login sessions.
- Restricted accounts cannot log in. Reactivation allows them to log in again.
- Deactivated accounts cannot be changed here. There is no account deletion.
- Hiding a listing removes it from the existing active-listings API. Hidden reviews remain protected from user editing by the existing rating endpoint and excluded by the existing average-rating database view.
- Reports currently support listings and reviews. Existing reports about sessions, messages, or users can be resolved or dismissed, but those targets cannot be hidden here.
- Pages show up to 100 reports, 200 reportable items per content type, 30 recent audit actions, and 500 accounts. Pagination and more advanced moderation policies are outside this small initial implementation.

## Main files

`api/community/routes.js` contains the community endpoint handler. It is registered in `api/server.js` and copied into the API image by `api/Dockerfile`.

`webui/src/pages/community.js` contains the three related views with their own stylesheet. Existing route declarations, shared navigation, and the login destination have small connection changes.

## Testing

`npm test --prefix api` runs the permission tests alongside existing authentication and rating tests.

`CI=true npm test --prefix webui -- --watchAll=false --runInBand --runTestsByPath src/pages/community.test.js src/pages/login.test.js src/pages/rate-session.test.js`

The PostgreSQL integration test in `api/community/postgres.test.js` requires `COMMUNITY_TEST_DATABASE` to match `skilltrade_community_test_<digits>` and expects a disposable local database initialized from schema.sql, seed.sql, and api/auth/schema.sql. It changes fixture passwords, content, and roles. Never point it at Azure or an existing shared database.

The integration test verifies three concurrent authenticated roles, reporting, duplicate protection, hiding listings and reviews, one audit per decision, rollback after an audit failure, account role changes, session revocation, restriction, reactivation, and safe account responses.

## Running locally

Rebuild both the frontend and API to run these changes. Preserve the same Azure override used to start the app if it should keep using Azure; the standard compose files default to the local database. No shared accounts were changed while developing or testing these tools.


## Contextual reporting and staff workspace

Users start a listing report from the listing's Report listing link in Explore, booking or their saved session details. The `/community?type=listing&id=<database ID>` page fetches and displays that specific content, rather than asking the user to identify it from a dropdown. They choose a concern category and describe what happened. The generic Community page shows their own report history and directions to report from content. Review context is supported by `/community?type=review&id=<review ID>`; connect this route when a public review component is introduced.

Moderators have a searchable queue, open/closed filters, the reported text beside the concern, a required decision reason and a review dialog before resolving, dismissing or hiding. Counts and the staff activity list come from saved records. Administrators have a searchable account directory and a focused account detail panel with role descriptions, restriction controls and confirmation of the exact access change. Own-account and last-admin protection remain enforced by the backend.

The UI retains shared navigation and a responsive lavender/navy layout. No extra database tables or Azure changes are required for these UI changes. Separate disposable test preview: http://127.0.0.1:18888/login; sam@example.com (user), morgan@example.com (moderator), jordan@example.com (administrator), password Trust-Preview-2026! applies to this preview only.
