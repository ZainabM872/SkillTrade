-- Apply explicitly to existing databases. No existing attendance rows are changed.
BEGIN;
SET LOCAL lock_timeout='5s';
ALTER TABLE skilltrade.attendance ADD COLUMN IF NOT EXISTS met_at timestamptz;
-- Pending confirmations and unresolved reports do not affect reliability.
-- Keep the original view columns/types so grants and dependent queries survive.
CREATE OR REPLACE VIEW skilltrade.user_reliability AS
WITH recorded_attendance AS (
 SELECT a.* FROM skilltrade.attendance a
 JOIN skilltrade.sessions s ON s.session_id=a.session_id
 WHERE (s.status='completed' AND a.status='attended')
    OR (s.status='cancelled' AND EXISTS (
      SELECT 1 FROM skilltrade.attendance missed
      WHERE missed.session_id=s.session_id AND missed.status='no_show'
    ))
)
SELECT u.user_id,
 count(*) FILTER (WHERE a.status='attended') AS attended,
 count(*) FILTER (WHERE a.status='no_show') AS no_shows,
 round(count(*) FILTER (WHERE a.status='attended')::numeric /
   nullif(count(*) FILTER (WHERE a.status IN ('attended','no_show')),0),2) AS reliability
FROM skilltrade.users u
LEFT JOIN recorded_attendance a ON a.user_id=u.user_id
GROUP BY u.user_id;
COMMIT;
