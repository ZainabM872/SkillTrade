-- Apply explicitly to an existing database after a backup. Historical bookings stay unchanged.
BEGIN;
SET LOCAL lock_timeout='5s';
CREATE TABLE IF NOT EXISTS skilltrade.session_exchanges (
 session_id bigint PRIMARY KEY REFERENCES skilltrade.sessions(session_id),
 kind varchar(10) NOT NULL CHECK(kind IN ('swap','points')),
 requested_by bigint NOT NULL REFERENCES skilltrade.users(user_id),
 partner_session_id bigint UNIQUE REFERENCES skilltrade.sessions(session_id),
 redemption_cost numeric(6,1) NOT NULL CHECK(redemption_cost>=0),
 CHECK((kind='swap' AND partner_session_id IS NOT NULL AND partner_session_id<>session_id AND redemption_cost=0)
    OR (kind='points' AND partner_session_id IS NULL AND redemption_cost>0))
);
-- Only replace ledger checks that describe transaction kinds; preserve amount/account checks.
DO $$ DECLARE constraint_name text; BEGIN
 IF (SELECT count(*) FROM pg_constraint WHERE conrelid='skilltrade.point_transactions'::regclass
     AND contype='c' AND pg_get_constraintdef(oid) LIKE '%type%')<>2 THEN
  RAISE EXCEPTION 'Unexpected ledger kind checks: review the schema before migrating';
 END IF;
 FOR constraint_name IN SELECT conname FROM pg_constraint WHERE conrelid='skilltrade.point_transactions'::regclass
 AND contype='c' AND pg_get_constraintdef(oid) LIKE '%type%' LOOP
 EXECUTE format('ALTER TABLE skilltrade.point_transactions DROP CONSTRAINT %I',constraint_name);
 END LOOP;
END $$;
ALTER TABLE skilltrade.point_transactions ADD CONSTRAINT transaction_kind CHECK(type IN ('session','grant','reversal','reward','redemption'));
ALTER TABLE skilltrade.point_transactions ADD CONSTRAINT transaction_shape CHECK (
 (type='session' AND session_id IS NOT NULL AND from_user_id IS NOT NULL AND to_user_id IS NOT NULL AND reverses_id IS NULL)
 OR (type='grant' AND session_id IS NULL AND from_user_id IS NULL AND to_user_id IS NOT NULL AND reverses_id IS NULL)
 OR (type='reversal' AND reverses_id IS NOT NULL AND from_user_id IS NOT NULL)
 OR (type='reward' AND session_id IS NOT NULL AND from_user_id IS NULL AND to_user_id IS NOT NULL AND reverses_id IS NULL)
 OR (type='redemption' AND session_id IS NOT NULL AND from_user_id IS NOT NULL AND to_user_id IS NULL AND reverses_id IS NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS one_teaching_reward ON skilltrade.point_transactions(session_id) WHERE type='reward';
CREATE UNIQUE INDEX IF NOT EXISTS one_learning_redemption ON skilltrade.point_transactions(session_id) WHERE type='redemption';
CREATE OR REPLACE FUNCTION skilltrade.reserved_points(person bigint) RETURNS numeric LANGUAGE sql STABLE
 SET search_path=skilltrade,pg_temp AS $$
 SELECT coalesce(sum(e.redemption_cost),0) FROM session_exchanges e JOIN sessions s USING(session_id)
 WHERE e.kind='points' AND s.learner_id=person AND s.status IN ('requested','confirmed','disputed')
$$;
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
   IF exchange.session_id IS NULL OR NEW.to_user_id<>s.teacher_id OR NEW.amount<>s.point_cost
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

-- Deferred validation checks both inserted lessons together at transaction commit.
CREATE OR REPLACE FUNCTION skilltrade.validate_exchange() RETURNS trigger LANGUAGE plpgsql
SET search_path=skilltrade,pg_temp AS $$
DECLARE s sessions; partner sessions; other session_exchanges;
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Agreed exchange terms cannot be changed or deleted'; END IF;
 SELECT * INTO STRICT s FROM sessions WHERE session_id=NEW.session_id;
 IF s.status<>'requested' OR NEW.requested_by NOT IN (s.teacher_id,s.learner_id)
 OR s.point_cost<>extract(epoch FROM (s.end_time-s.start_time))/240
 THEN RAISE EXCEPTION 'New exchanges must match a requested teaching session'; END IF;
 IF NEW.kind='points' THEN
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
DROP TRIGGER IF EXISTS exchange_terms_valid ON skilltrade.session_exchanges;
CREATE CONSTRAINT TRIGGER exchange_terms_valid AFTER INSERT OR UPDATE OR DELETE ON skilltrade.session_exchanges
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION skilltrade.validate_exchange();
COMMIT;
