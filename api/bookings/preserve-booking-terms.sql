-- Replace only session validation; existing bookings and listing records stay unchanged.
BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE OR REPLACE FUNCTION skilltrade.validate_session() RETURNS trigger LANGUAGE plpgsql SET search_path = skilltrade, pg_temp AS $$
    DECLARE l skill_listings%ROWTYPE; needs_check boolean := false;
    BEGIN

    -- 1. Load the skill listing the session points at
    SELECT * INTO STRICT l FROM skill_listings WHERE listing_id = NEW.listing_id;

    -- 2. New session  must match with its listing
    IF TG_OP = 'INSERT' THEN
        IF l.status <> 'active' THEN
        RAISE EXCEPTION 'Sessions can only be booked on active listings';
        END IF;

        IF NEW.teacher_id <> l.teacher_id THEN
        RAISE EXCEPTION 'Session teacher must be the listing''s teacher';
        END IF;

        IF NEW.point_cost <> l.point_cost THEN
        RAISE EXCEPTION 'Session point_cost must match the listing cost';
        END IF;

    -- 3. If the session already exists the following fields are frozen
    ELSIF NEW.teacher_id <> OLD.teacher_id
     OR NEW.learner_id <> OLD.learner_id
     OR NEW.listing_id <> OLD.listing_id
     OR NEW.point_cost <> OLD.point_cost THEN
    RAISE EXCEPTION 'Teacher, learner, listing and cost cannot change after booking';
   END IF;

    -- 4. New bookings use the listing duration. Saved bookings keep their agreed
    -- length, even if the teacher later changes the listing. Rescheduling may
    -- move the time, but cannot silently change the length of that agreement.
    IF TG_OP = 'INSERT' THEN
        IF NEW.end_time - NEW.start_time <> l.duration_minutes * interval '1 minute' THEN
            RAISE EXCEPTION 'Session length must match the listing duration';
        END IF;
    ELSIF NEW.end_time - NEW.start_time <> OLD.end_time - OLD.start_time THEN
        RAISE EXCEPTION 'Agreed session duration cannot change after booking';
    END IF;

    -- 5. Check the current offer when creating a booking or changing its mode.
    -- A status update (accept, cancel, complete) must not invalidate an already
    -- agreed mode just because the listing has since changed.
    IF TG_OP = 'INSERT' OR NEW.mode IS DISTINCT FROM OLD.mode THEN
        IF (NEW.mode = 'online' AND l.session_mode = 'in_person')
        OR (NEW.mode = 'in_person' AND l.session_mode = 'online') THEN
            RAISE EXCEPTION 'Session mode is not offered by this listing';
        END IF;
    END IF;

    -- 6. Decide if the double booking check is needed
    IF NEW.status = 'confirmed' THEN
        IF TG_OP = 'INSERT' THEN
            needs_check := true;
        ELSIF OLD.status <> 'confirmed'
            OR OLD.start_time <> NEW.start_time
            OR OLD.end_time <> NEW.end_time THEN
            needs_check := true;
        END IF;
    END IF;

    -- 7. Both people must be free before a session becomes confirmed
    -- Double booking check
    IF needs_check THEN
        -- Lock both users into the session
        PERFORM user_id
        FROM users
        WHERE user_id IN (NEW.teacher_id, NEW.learner_id)
        ORDER BY user_id
        FOR UPDATE;

        IF EXISTS (
        SELECT 1
        FROM sessions s
        WHERE s.session_id IS DISTINCT FROM NEW.session_id
            AND s.status = 'confirmed'
            AND (s.teacher_id IN (NEW.teacher_id, NEW.learner_id)
            OR s.learner_id IN (NEW.teacher_id, NEW.learner_id))
            AND tstzrange(s.start_time, s.end_time) && tstzrange(NEW.start_time, NEW.end_time)
        ) THEN
        RAISE EXCEPTION 'A participant already has a confirmed session at that time';
        END IF;
    END IF;
    RETURN NEW;
END $$;
COMMIT;
