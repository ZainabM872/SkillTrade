# Free community sessions

Teachers can check **Offer a free community session** when creating a listing.
That choice stays with the draft through availability and review and is saved as
`skill_listings.is_community`. It defaults to false for all existing listings.

Learners book these listings with zero points and no return lesson. The booking is
saved with exchange kind `community` and zero redemption cost. No point reservation,
teaching reward or redemption ledger transaction is created, even after completion.
The database rejects attempts to insert a teaching reward for a community booking.

Community listings appear in Explore, the homepage and the teacher's profile.
The **Free community sessions** cost filter and FAQ link let a new learner find them.
They cannot be used as the reciprocal teaching offer in a skill swap.

Booking times, teacher acceptance, approved in-person locations, online meeting links,
cancellation, attendance, moderator no-show review, reliability and ratings all reuse
the existing flows. Both people still confirm completion before rating. Repeated
completion stays settled without manufacturing credits. Online listings skip physical
meeting-location entry and can publish without a physical address; in-person and mixed
formats still require approved meeting locations.

A saved booking keeps its agreed exchange kind if a listing later changes. Existing
standard listings, bookings, balances and ledger records are not repriced. Standard
teaching continues to earn 15 points per hour; learning-only bookings cost 60 per hour.
A free booking does not clear a previously owed swap return lesson.

## Data and deployment

`api/exchanges/community-sessions.sql` is a focused, repeatable migration requiring the
existing exchange migration. It adds the default-false listing flag, allows the community
exchange kind and updates exchange validation and ledger reward protection.

The positive `point_cost` column remains the nominal historical teaching rate because
existing booking validation requires it. For a community session, actual cost and
reward are both zero, determined by the frozen exchange kind. UI displays use that kind
and the listing flag, not the nominal teaching rate.

The fresh schema includes the new definitions. The focused migration was applied to
shared Azure on November 27, 2026, after a verified full backup and a twice-applied
rehearsal on the restored backup. Existing records, reservations, view permissions and
function identities were preserved, and the balance audit reported zero discrepancies.
The actual publishing/booking/completion/rating/moderation flow also passed against a
separate Azure test database, which was removed afterward. No demo users or bookings
were added to the shared database. Update the API and UI together using the Azure image
in `docker/Dockerfile.azure`; see `docs/azure-deployment.md`. Never rerun the full schema
or seed over shared records.

## Checks

The dedicated `api/exchanges/community.test.js` runs the actual application server against
a disposable database. It tests publishing, zero-balance booking, forged price/teacher
fields, prevention of free bookings on standard offers, completion and refresh, repeated
completion, unchanged balances, database reward rejection, saved ratings, cancellation,
no-show moderation and standard points/swap compatibility. The migration is applied twice
without changing existing balances. Frontend tests cover the draft flag, publishing,
zero-point booking, profile rewards, exclusion from swaps and the free-session filter.

Validation: 105 frontend tests and the production build passed. The dedicated community
flow and standard booking, swap, points, attendance and moderation integration checks
passed. The broad API unit run retains the existing login-response expectation mismatch
documented in the rating/points notes; authentication implementation is unchanged.
