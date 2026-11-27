# Session completion

The old local-only completion preview has been replaced with the database-backed ratings and points flow. See `ratings-and-points.md` for the endpoint contract, two-person attendance confirmation, payment safeguards, decimal migration, integration boundaries, and tests.

Use `/session-started?sessionId=<real database session ID>` or pass a real `sessionId` / `session.session_id` in router state. Direct visits without a database ID offer the authenticated account's saved sessions instead of pretending that a sample session completed.
