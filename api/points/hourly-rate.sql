-- Enforce new or explicitly repriced offers without changing historical agreed session costs.
CREATE OR REPLACE FUNCTION skilltrade.enforce_hourly_listing_rate() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.duration_minutes < 30 OR NEW.duration_minutes > 240 OR NEW.duration_minutes % 30 <> 0 THEN
   RAISE EXCEPTION 'Session duration must be 30 to 240 minutes in 30-minute increments' USING ERRCODE='23514';
 END IF;
 NEW.point_cost := NEW.duration_minutes::numeric / 4;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS listing_hourly_rate ON skilltrade.skill_listings;
CREATE TRIGGER listing_hourly_rate BEFORE INSERT OR UPDATE OF duration_minutes,point_cost
 ON skilltrade.skill_listings FOR EACH ROW EXECUTE FUNCTION skilltrade.enforce_hourly_listing_rate();
