-- Run explicitly against an existing database; do not rerun the full schema or seed.
BEGIN;
CREATE TABLE IF NOT EXISTS skilltrade.listing_availability (
 listing_id bigint NOT NULL REFERENCES skilltrade.skill_listings(listing_id) ON DELETE CASCADE,
 day_of_week smallint NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
 start_time time NOT NULL,
 end_time time NOT NULL,
 CHECK (end_time > start_time),
 PRIMARY KEY(listing_id,day_of_week,start_time)
);
-- Earlier publishing code saved only a start time. Preserve those offers and
-- derive their end from the listing's duration, matching the original UI.
ALTER TABLE skilltrade.listing_availability ADD COLUMN IF NOT EXISTS end_time time;
UPDATE skilltrade.listing_availability a
 SET end_time=(a.start_time+make_interval(mins=>l.duration_minutes))::time
 FROM skilltrade.skill_listings l
 WHERE a.listing_id=l.listing_id AND a.end_time IS NULL;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM skilltrade.listing_availability WHERE end_time IS NULL OR end_time<=start_time) THEN
  RAISE EXCEPTION 'Some availability crosses midnight or has invalid times. Review those offers before migrating.';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='skilltrade.listing_availability'::regclass AND conname='listing_availability_end_after_start') THEN
  ALTER TABLE skilltrade.listing_availability ADD CONSTRAINT listing_availability_end_after_start CHECK(end_time>start_time);
 END IF;
END $$;
ALTER TABLE skilltrade.listing_availability ALTER COLUMN end_time SET NOT NULL;
COMMIT;
