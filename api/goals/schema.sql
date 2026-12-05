BEGIN;
SET LOCAL lock_timeout = '5s'; -- timeout for 5 seconds for simultaneous work 

-- edit the learning goals table to include the target sessions specified by the user
ALTER TABLE skilltrade.learning_goals
  ADD COLUMN IF NOT EXISTS target_sessions integer NOT NULL DEFAULT 1
  CHECK (target_sessions > 0);

-- this additional Table creates the listings that belong to a goal
CREATE TABLE IF NOT EXISTS skilltrade.learning_goal_listings (
  goal_id bigint NOT NULL REFERENCES skilltrade.learning_goals(goal_id) ON DELETE CASCADE,
  listing_id bigint NOT NULL REFERENCES skilltrade.skill_listings(listing_id) ON DELETE CASCADE,
  PRIMARY KEY (goal_id, listing_id)
);

-- Copies the data of goal to listing links to the new table we defined 
INSERT INTO skilltrade.learning_goal_listings (goal_id, listing_id)
SELECT goal_id, listing_id
FROM skilltrade.learning_goals
WHERE listing_id IS NOT NULL
ON CONFLICT DO NOTHING;

COMMIT;