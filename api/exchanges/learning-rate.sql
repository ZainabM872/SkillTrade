-- New learning-only bookings cost 30 points/hour; teaching remains 15 points/hour.
-- Apply after community-sessions.sql. Existing exchange prices and ledger rows stay unchanged.
BEGIN;
SET LOCAL lock_timeout='5s';
CREATE OR REPLACE FUNCTION skilltrade.validate_exchange() RETURNS trigger LANGUAGE plpgsql
SET search_path=skilltrade,pg_temp AS $$
DECLARE s sessions; partner sessions; other session_exchanges;
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Agreed exchange terms cannot be changed or deleted'; END IF;
 SELECT * INTO STRICT s FROM sessions WHERE session_id=NEW.session_id;
 IF s.status<>'requested' OR NEW.requested_by NOT IN (s.teacher_id,s.learner_id)
 OR s.point_cost<>extract(epoch FROM (s.end_time-s.start_time))/240
 THEN RAISE EXCEPTION 'New exchanges must match a requested teaching session'; END IF;
 IF (NEW.kind='community') IS DISTINCT FROM (SELECT is_community FROM skill_listings WHERE listing_id=s.listing_id)
 THEN RAISE EXCEPTION 'The booking must match the listing community option'; END IF;
 IF NEW.kind='community' THEN
  IF NEW.requested_by<>s.learner_id OR NEW.redemption_cost<>0
  THEN RAISE EXCEPTION 'Community sessions are free and require no return lesson'; END IF;
 ELSIF NEW.kind='points' THEN
  IF NEW.requested_by<>s.learner_id OR NEW.redemption_cost<>extract(epoch FROM (s.end_time-s.start_time))/120
  THEN RAISE EXCEPTION 'Learning-only cost must be 30 points per hour'; END IF;
 ELSE
  SELECT * INTO STRICT partner FROM sessions WHERE session_id=NEW.partner_session_id;
  SELECT * INTO STRICT other FROM session_exchanges WHERE session_id=NEW.partner_session_id;
  IF other.kind<>'swap' OR other.partner_session_id<>s.session_id OR other.requested_by<>NEW.requested_by
   OR partner.teacher_id<>s.learner_id OR partner.learner_id<>s.teacher_id
   OR partner.end_time-partner.start_time<>s.end_time-s.start_time
   OR tstzrange(s.start_time,s.end_time) && tstzrange(partner.start_time,partner.end_time)
  THEN RAISE EXCEPTION 'A skill swap requires reciprocal, equal-length, nonoverlapping lessons'; END IF;
 END IF;
 RETURN NEW;
END $$;
COMMIT;
