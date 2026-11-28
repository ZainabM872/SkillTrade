-- Add free community sessions without changing historical listing prices or booking terms.
-- Requires exchanges/schema.sql. Apply explicitly to existing databases after a backup.
BEGIN;
SET LOCAL lock_timeout='5s';
ALTER TABLE skilltrade.skill_listings ADD COLUMN IF NOT EXISTS is_community boolean NOT NULL DEFAULT false;
ALTER TABLE skilltrade.session_exchanges DROP CONSTRAINT IF EXISTS session_exchanges_kind_check;
ALTER TABLE skilltrade.session_exchanges ADD CONSTRAINT session_exchanges_kind_check CHECK(kind IN ('swap','points','community'));
ALTER TABLE skilltrade.session_exchanges DROP CONSTRAINT IF EXISTS session_exchanges_check;
ALTER TABLE skilltrade.session_exchanges ADD CONSTRAINT session_exchanges_check CHECK (
 (kind='swap' AND partner_session_id IS NOT NULL AND partner_session_id<>session_id AND redemption_cost=0)
 OR (kind='points' AND partner_session_id IS NULL AND redemption_cost>0)
 OR (kind='community' AND partner_session_id IS NULL AND redemption_cost=0)
);
-- point_cost remains the nominal teaching rate required by historical session validation.
-- The saved exchange kind defines actual spending/rewards. Community sessions create no ledger entries.
CREATE OR REPLACE FUNCTION skilltrade.apply_points() RETURNS trigger LANGUAGE plpgsql SET search_path=skilltrade,pg_temp AS $$
DECLARE s sessions; original point_transactions; exchange session_exchanges;
BEGIN
 PERFORM user_id FROM users WHERE user_id IN (NEW.from_user_id,NEW.to_user_id) ORDER BY user_id FOR UPDATE;
 IF NEW.type IN ('session','reward','redemption') THEN
  SELECT * INTO STRICT s FROM sessions WHERE session_id=NEW.session_id FOR UPDATE;
  SELECT * INTO exchange FROM session_exchanges WHERE session_id=s.session_id;
  IF s.status<>'completed' THEN RAISE EXCEPTION 'Points require a completed session'; END IF;
  IF NEW.type='session' THEN
   IF exchange.session_id IS NOT NULL OR NEW.from_user_id<>s.learner_id OR NEW.to_user_id<>s.teacher_id OR NEW.amount<>s.point_cost
   THEN RAISE EXCEPTION 'Payment must match a historical session'; END IF;
  ELSIF NEW.type='reward' THEN
   IF exchange.session_id IS NULL OR exchange.kind='community' OR NEW.to_user_id<>s.teacher_id OR NEW.amount<>s.point_cost
   THEN RAISE EXCEPTION 'Reward must match the completed teaching session'; END IF;
  ELSE
   IF exchange.kind IS DISTINCT FROM 'points' OR NEW.from_user_id<>s.learner_id OR NEW.amount<>exchange.redemption_cost
   THEN RAISE EXCEPTION 'Redemption must match the learning-only booking'; END IF;
  END IF;
 ELSIF NEW.type='reversal' THEN
  SELECT * INTO STRICT original FROM point_transactions WHERE transaction_id=NEW.reverses_id;
  IF original.type='reversal' OR NEW.amount<>original.amount
   OR NEW.from_user_id IS DISTINCT FROM original.to_user_id OR NEW.to_user_id IS DISTINCT FROM original.from_user_id
   OR NEW.session_id IS DISTINCT FROM original.session_id THEN RAISE EXCEPTION 'Reversal must exactly reverse an original transaction'; END IF;
 END IF;
 IF NEW.from_user_id IS NOT NULL THEN
  UPDATE users SET point_balance=point_balance-NEW.amount WHERE user_id=NEW.from_user_id
   AND point_balance-NEW.amount>=reserved_points(NEW.from_user_id);
  IF NOT FOUND THEN RAISE EXCEPTION 'Insufficient unreserved points'; END IF;
 END IF;
 IF NEW.to_user_id IS NOT NULL THEN UPDATE users SET point_balance=point_balance+NEW.amount WHERE user_id=NEW.to_user_id; END IF;
 RETURN NEW;
END $$;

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
  IF NEW.requested_by<>s.learner_id OR NEW.redemption_cost<>extract(epoch FROM (s.end_time-s.start_time))/60
  THEN RAISE EXCEPTION 'Learning-only cost must be 60 points per hour'; END IF;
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
