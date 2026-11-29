const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  http = require("node:http");
const { Pool } = require("pg"),
  argon2 = require("argon2");
const { createAuthRoutes, isProtectedWrite } = require("../auth/routes");
const { createBookingRoutes } = require("../bookings/routes");
const { createPointRoutes } = require("../points/routes");
const { createAttendanceRoutes } = require("../attendance/routes");
const { createRatingRoutes } = require("../ratings/routes");
const { createCommunityRoutes } = require("../community/routes");
test(
  "PostgreSQL: linked swaps, reserved learning points, rewards, attendance and unchanged historical bookings",
  { skip: !process.env.EXCHANGE_TEST_DATABASE },
  async (t) => {
    assert.match(
      process.env.EXCHANGE_TEST_DATABASE,
      /^skilltrade_exchanges_test_\d+$/,
    );
    const pool = new Pool({
      host: "127.0.0.1",
      port: 3307,
      user: "postgres",
      database: process.env.EXCHANGE_TEST_DATABASE,
      password: fs
        .readFileSync(
          path.join(__dirname, "../../secrets/db_password.txt"),
          "utf8",
        )
        .trim(),
    });
    t.after(() => pool.end());
    const before = (
      await pool.query(
        "SELECT user_id,point_balance FROM skilltrade.users ORDER BY user_id",
      )
    ).rows;
    // An existing database can apply this migration repeatedly without changing old bookings/balances.
    for (let i = 0; i < 2; i++)
      await pool.query(
        fs.readFileSync(path.join(__dirname, "schema.sql"), "utf8"),
      );
    // Prepare an agreed 60-point booking BEFORE the rate change. The migration must preserve it.
    const oldPaid = (await pool.query(`INSERT INTO skilltrade.sessions
      (listing_id,teacher_id,learner_id,start_time,end_time,mode,meeting_link,point_cost,status)
      VALUES(1,1,2,now()-interval '90 days',now()-interval '90 days'+interval '1 hour',
      'online','https://example.invalid/old-price',15,'requested') RETURNING session_id`)).rows[0].session_id;
    await pool.query("INSERT INTO skilltrade.session_exchanges(session_id,kind,requested_by,redemption_cost) VALUES($1,'points',2,60)",[oldPaid]);
    await pool.query("UPDATE skilltrade.sessions SET status='confirmed' WHERE session_id=$1",[oldPaid]);
    for (let i = 0; i < 2; i++)
      await pool.query(fs.readFileSync(path.join(__dirname, "learning-rate.sql"), "utf8"));
    assert.equal(Number((await pool.query('SELECT redemption_cost FROM skilltrade.session_exchanges WHERE session_id=$1',[oldPaid])).rows[0].redemption_cost),60);

    assert.deepEqual(
      (
        await pool.query(
          "SELECT user_id,point_balance FROM skilltrade.users ORDER BY user_id",
        )
      ).rows,
      before,
    );
    // New exchange rows cannot bypass the new rate by submitting the old price directly.
    const invalid = await pool.connect();
    try {
      await invalid.query('BEGIN');
      const forged=(await invalid.query(`INSERT INTO skilltrade.sessions
        (listing_id,teacher_id,learner_id,start_time,end_time,mode,point_cost,status)
        VALUES(1,1,2,now()-interval '91 days',now()-interval '91 days'+interval '1 hour','online',15,'requested') RETURNING session_id`)).rows[0].session_id;
      await invalid.query("INSERT INTO skilltrade.session_exchanges(session_id,kind,requested_by,redemption_cost) VALUES($1,'points',2,60)",[forged]);
      await assert.rejects(invalid.query('COMMIT'), /30 points per hour/);
    } finally {
      await invalid.query('ROLLBACK');
      invalid.release();
    }
    const password = "Exchange-Test-2026!";
    await pool.query("UPDATE skilltrade.users SET password_hash=$1", [
      await argon2.hash(password),
    ]);
    // Separate zero-balance participants prove swaps do not require starting credit.
    const people = (
      await pool.query(
        "INSERT INTO skilltrade.users(name,email,password_hash,role) SELECT name,email,password_hash,'student' FROM (VALUES ('Swap teacher','teacher@example.invalid'),('Swap learner','learner@example.invalid')) names(name,email) CROSS JOIN (SELECT password_hash FROM skilltrade.users LIMIT 1) p RETURNING user_id,email",
      )
    ).rows;
    const [teacher, learner] = people.map((p) => p.user_id);
    const auth = createAuthRoutes({ pool }),
      deps = { pool, authenticate: auth.authenticate, isProtectedWrite },
      booking = createBookingRoutes(deps),
      points = createPointRoutes(deps),
      attendance = createAttendanceRoutes(deps),
      community = createCommunityRoutes(deps),
      ratings = createRatingRoutes(deps);
    const server = http.createServer(async (req, res) => {
      const u = new URL(req.url, "http://localhost");
      if (await auth.handleAuthRequest(req, res, u.pathname)) return;
      if (await booking(req, res, u)) return;
      for (const handler of [points, attendance, community, ratings])
        if (await handler(req, res, u.pathname)) return;
      res.writeHead(404);
      res.end("{}");
    });
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    t.after(() => new Promise((r) => server.close(r)));
    const cookies = {};
    async function call(actor, url, method = "GET", body, status = 200) {
      const r = await fetch(`http://127.0.0.1:${server.address().port}${url}`, {
        method,
        headers: {
          "Content-Type": "application/json",
          "X-SkillTrade-Request": "1",
          Cookie: cookies[actor] || "",
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      const data = await r.json();
      assert.equal(r.status, status, JSON.stringify(data));
      if (r.headers.has("set-cookie"))
        cookies[actor] = r.headers.get("set-cookie").split(";")[0];
      return data;
    }
    for (const [actor, email] of [
      ["teacher", people[0].email],
      ["learner", people[1].email],
      ["outsider", "taylor@example.com"],
      ["mod", "morgan@example.com"],
    ])
      await call(actor, "/api/auth/login", "POST", { email, password });
    async function offer(user, title, minutes = 60) {
      const l = (
        await pool.query(
          "INSERT INTO skilltrade.skill_listings(teacher_id,category_id,title,description,difficulty,session_mode,duration_minutes,point_cost,status) VALUES($1,1,$2,'Exchange integration test','Beginner','online',$3,999,'active') RETURNING *",
          [user, title, minutes],
        )
      ).rows[0];
      await pool.query(
        "INSERT INTO skilltrade.listing_availability(listing_id,day_of_week,start_time,end_time) SELECT $1,n,'09:00','18:00' FROM generate_series(0,6)n",
        [l.listing_id],
      );
      return l;
    }
    const first = await offer(teacher, "Photography"),
      second = await offer(learner, "Guitar"),
      short = await offer(learner, "Short skill", 30);
    // Profile and swaps share the signed-in user's published teaching listings.
    const mySkills = (await call('learner','/api/teaching-listings')).listings;
    assert.deepEqual(mySkills.map(row=>row.listing_id).sort(),[second.listing_id,short.listing_id].sort());
    assert.equal(mySkills.find(row=>row.listing_id===second.listing_id).description,'Exchange integration test');
    assert.ok(!(await call('teacher',`/api/teaching-listings?userId=${learner}`)).listings.some(row=>row.listing_id===second.listing_id));
    const signedOut = await fetch(`http://127.0.0.1:${server.address().port}/api/teaching-listings`);
    assert.equal(signedOut.status,401);
    await pool.query("UPDATE skilltrade.skill_listings SET status='hidden' WHERE listing_id=$1",[short.listing_id]);
    assert.ok(!(await call('learner','/api/teaching-listings')).listings.some(row=>row.listing_id===short.listing_id));
    await pool.query("UPDATE skilltrade.skill_listings SET status='active' WHERE listing_id=$1",[short.listing_id]);
    const date = new Date(Date.now() + 15 * 86400000)
      .toISOString()
      .slice(0, 10);
    const options = await call(
      "learner",
      `/api/listings/${first.listing_id}/booking-options?date=${date}`,
    );
    assert.deepEqual(options.swapOffers,(await call('learner','/api/teaching-listings')).listings);
    assert.equal(options.learningCost, 30);
    assert.equal(options.availablePoints, 0);
    assert.ok(
      options.swapOffers.some((l) => l.listing_id === second.listing_id),
    );
    const plan = {
      listingId: first.listing_id,
      startTime: options.slots[0].start_time,
      mode: "online",
      locationId: null,
    };
    await call(
      "learner",
      "/api/sessions",
      "POST",
      { ...plan, bookingKind: "points" },
      409,
    );
    await call(
      "learner",
      `/api/listings/${first.listing_id}/booking-options?date=${date}&swapWith=${second.listing_id}`,
      "GET",
      null,
      403,
    );
    const returnOptions = await call(
      "learner",
      `/api/listings/${second.listing_id}/booking-options?date=${date}&swapWith=${first.listing_id}`,
    );
    const returnLesson = {
      listingId: second.listing_id,
      startTime: returnOptions.slots[3].start_time,
      mode: "online",
      locationId: null,
    };
    await call(
      "learner",
      "/api/sessions",
      "POST",
      {
        ...plan,
        bookingKind: "swap",
        returnLesson: { ...returnLesson, listingId: first.listing_id },
      },
      403,
    );
    await call(
      "learner",
      "/api/sessions",
      "POST",
      {
        ...plan,
        bookingKind: "swap",
        returnLesson: { ...returnLesson, listingId: short.listing_id },
      },
      400,
    );
    await call(
      "learner",
      "/api/sessions",
      "POST",
      {
        ...plan,
        bookingKind: "swap",
        returnLesson: { ...returnLesson, startTime: plan.startTime },
      },
      409,
    );
    assert.equal(
      (
        await pool.query(
          "SELECT count(*)::int n FROM skilltrade.session_exchanges WHERE session_id<>$1",
          [oldPaid],
        )
      ).rows[0].n,
      0,
    );
    const saved = await call(
        "learner",
        "/api/sessions",
        "POST",
        { ...plan, bookingKind: "swap", returnLesson },
        201,
      ),
      id = saved.session_id;
    const savedSession = (await call("learner", `/api/sessions/${id}`)).session,
      other = savedSession.partner_session_id;
    assert.equal(savedSession.booking_kind, "swap");
    assert.equal(
      (await call("learner", `/api/sessions/${other}`)).session
        .partner_session_id,
      id,
    );
    await call("outsider", `/api/sessions/${other}`, "GET", null, 404);
    assert.equal(
      (await call("learner", "/api/points")).account.point_balance,
      "0.0",
    );
    await call(
      "learner",
      `/api/sessions/${id}/accept`,
      "POST",
      {
        meetingLink: "https://example.invalid/first",
        partnerMeetingLink: "https://example.invalid/second",
      },
      403,
    );
    await call(
      "teacher",
      `/api/sessions/${id}/accept`,
      "POST",
      {
        meetingLink: "https://example.invalid/first",
        partnerMeetingLink: "http://example.invalid/second",
      },
      400,
    );
    assert.equal(
      (await call("teacher", `/api/sessions/${id}`)).session.status,
      "requested",
    ); // No half-accepted swap.
    await call("teacher", `/api/sessions/${id}/accept`, "POST", {
      meetingLink: "https://example.invalid/first",
      partnerMeetingLink: "https://example.invalid/second",
    });
    assert.equal(
      (await call("learner", `/api/sessions/${other}`)).session.status,
      "confirmed",
    );
    const confirm = (actor, session, status = 200) =>
      call(
        actor,
        `/api/point-sessions/${session}/confirm`,
        "POST",
        { confirmed: true },
        status,
      );
    await confirm("learner", id, 409); // Cannot earn by confirming a future lesson.
    await pool.query(
      "UPDATE skilltrade.sessions SET start_time=now()-interval '5 days',end_time=now()-interval '5 days'+interval '1 hour' WHERE session_id=$1",
      [id],
    );
    assert.equal((await confirm("learner", id)).settled, false);
    assert.equal((await confirm("teacher", id)).settled, true);
    await Promise.all([confirm("teacher", id), confirm("learner", id)]);
    assert.equal(
      (await call("teacher", "/api/points")).account.point_balance,
      "15.0",
    );
    assert.equal(
      (await call("learner", "/api/points")).account.point_balance,
      "0.0",
    );
    await call(
      "learner",
      "/api/sessions",
      "POST",
      {
        ...plan,
        startTime: options.slots[6].start_time,
        bookingKind: "points",
      },
      409,
    ); // Return lesson is still owed.
    await call("learner", `/api/sessions/${other}/cancel`, "POST", {}, 409); // Cannot cancel teaching after receiving the lesson.
    await pool.query(
      "UPDATE skilltrade.sessions SET start_time=now()-interval '4 days',end_time=now()-interval '4 days'+interval '1 hour' WHERE session_id=$1",
      [other],
    );
    await confirm("teacher", other);
    await confirm("learner", other);
    assert.equal(
      (await call("learner", "/api/points")).account.point_balance,
      "15.0",
    );
    assert.equal(
      (
        await pool.query(
          "SELECT count(*)::int n FROM skilltrade.point_transactions WHERE session_id IN ($1,$2) AND type='reward'",
          [id, other],
        )
      ).rows[0].n,
      2,
    );
    // Reserve credits without charging, prevent overbooking the same balance, and release on cancellation.
    await pool.query(
      "INSERT INTO skilltrade.point_transactions(to_user_id,amount,type,idempotency_key) VALUES($1,15,'grant','exchange-test-credit')",
      [learner],
    );
    const paid = (
      await call(
        "learner",
        "/api/sessions",
        "POST",
        { ...plan, bookingKind: "points" },
        201,
      )
    ).session_id;
    let account = (await call("learner", "/api/points")).account;
    assert.equal(Number(account.point_balance), 30);
    assert.equal(Number(account.reserved_points), 30);
    assert.equal(Number(account.available_points), 0);
    await call(
      "learner",
      "/api/sessions",
      "POST",
      {
        ...plan,
        startTime: options.slots[6].start_time,
        bookingKind: "points",
      },
      409,
    );
    await call("teacher", `/api/sessions/${paid}/cancel`, "POST", {});
    assert.equal(
      Number((await call("learner", "/api/points")).account.available_points),
      30,
    );
    const paid2 = (
      await call(
        "learner",
        "/api/sessions",
        "POST",
        { ...plan, bookingKind: "points" },
        201,
      )
    ).session_id;
    await call("teacher", `/api/sessions/${paid2}/accept`, "POST", {
      meetingLink: "https://example.invalid/points",
    });
    await pool.query(
      "UPDATE skilltrade.sessions SET start_time=now()-interval '3 days',end_time=now()-interval '3 days'+interval '1 hour' WHERE session_id=$1",
      [paid2],
    );
    await confirm("teacher", paid2);
    await confirm("learner", paid2);
    await confirm("teacher", paid2);
    assert.equal(
      Number((await call("learner", "/api/points")).account.point_balance),
      0,
    );
    assert.equal(
      Number((await call("teacher", "/api/points")).account.point_balance),
      30,
    );
    const ledger = (
      await pool.query(
        "SELECT type,amount FROM skilltrade.point_transactions WHERE session_id=$1 ORDER BY type",
        [paid2],
      )
    ).rows;
    assert.deepEqual(ledger, [
      { type: "redemption", amount: "30.0" },
      { type: "reward", amount: "15.0" },
    ]);
    assert.equal(
      (await call("learner", `/api/sessions/${paid2}`)).session.status,
      "completed",
    );
    // Ratings persist and update the teacher's profile average without moving points.
    const pointsBeforeRating = (await call('teacher','/api/points')).account.point_balance;
    const newReview = (await call('learner',`/api/sessions/${paid2}/rating`,'PUT',{rating:5,comment:'Clear lesson.'})).review;
    assert.equal(Number((await call('teacher','/api/points')).account.average_rating),5);
    assert.equal((await call('teacher','/api/points')).account.review_count,1);
    const editedReview = (await call('learner',`/api/sessions/${paid2}/rating`,'PUT',{rating:4,comment:'Updated feedback.'})).review;
    assert.equal(editedReview.review_id,newReview.review_id);
    assert.equal((await call('learner',`/api/sessions/${paid2}/rating`)).review.comment,'Updated feedback.');
    assert.equal(Number((await call('teacher','/api/points')).account.average_rating),4);
    assert.equal((await call('teacher','/api/points')).account.review_count,1);
    assert.equal((await call('teacher','/api/points')).account.point_balance,pointsBeforeRating);
    await call('outsider',`/api/sessions/${paid2}/rating`,'PUT',{rating:1},404);
    const received=(await call('teacher','/api/reviews/received')).reviews;
    assert.equal(received.length,1);
    assert.equal(received[0].review_id,newReview.review_id);
    assert.equal(received[0].comment,'Updated feedback.');
    assert.equal(received[0].rating,4);
    assert.equal(received[0].reviewer_name,'Swap learner');
    assert.equal(received[0].skill,'Photography');
    assert.equal(received[0].password_hash,undefined);
    assert.equal(received[0].email,undefined);
    assert.deepEqual((await call('outsider',`/api/reviews/received?userId=${teacher}`)).reviews,[]);
    const ratingReport=(await call('teacher','/api/reports','POST',{targetType:'review',targetId:newReview.review_id,reason:'Please review this feedback.'},201)).report;
    await call('mod',`/api/moderation/reports/${ratingReport.report_id}`,'PATCH',{action:'hide',reason:'Review removed after moderation.'});
    const afterHiding=(await call('teacher','/api/points')).account;
    assert.equal(afterHiding.review_count,0);assert.equal(afterHiding.average_rating,null);
    await call('learner',`/api/sessions/${paid2}/rating`,'PUT',{rating:5,comment:'Cannot restore hidden review.'},409);
    assert.equal((await call('learner',`/api/sessions/${paid2}/rating`)).review.status,'hidden');
    assert.equal(afterHiding.point_balance,pointsBeforeRating);
    assert.deepEqual((await call('teacher','/api/reviews/received')).reviews,[]);

    // Unstarted swap cancellation cancels both legs and moves no points.
    const swap2 = (
      await call(
        "learner",
        "/api/sessions",
        "POST",
        { ...plan, bookingKind: "swap", returnLesson },
        201,
      )
    ).session_id;
    const swap2Other = (await call("learner", `/api/sessions/${swap2}`)).session
      .partner_session_id;
    await call("teacher", `/api/sessions/${swap2}/cancel`, "POST", {});
    assert.equal(
      (await call("learner", `/api/sessions/${swap2Other}`)).session.status,
      "cancelled",
    );
    // A missed points booking holds its reservation during review and releases it without rewards afterward.
    await pool.query(
      "INSERT INTO skilltrade.point_transactions(to_user_id,amount,type,idempotency_key) VALUES($1,30,'grant','exchange-no-show-credit')",
      [learner],
    );
    const missed = (
      await call(
        "learner",
        "/api/sessions",
        "POST",
        { ...plan, bookingKind: "points" },
        201,
      )
    ).session_id;
    await call("teacher", `/api/sessions/${missed}/accept`, "POST", {
      meetingLink: "https://example.invalid/missed",
    });
    await pool.query(
      "UPDATE skilltrade.sessions SET start_time=now()-interval '2 days',end_time=now()-interval '2 days'+interval '1 hour' WHERE session_id=$1",
      [missed],
    );
    const reliabilityBefore = (await call("teacher", "/api/points")).account
      .reliability;
    await call(
      "learner",
      `/api/sessions/${missed}/attendance/no-show`,
      "POST",
      { reason: "The teacher did not attend our lesson." },
    );
    assert.equal(
      Number((await call("learner", "/api/points")).account.available_points),
      0,
    );
    assert.equal(
      (await call("teacher", "/api/points")).account.reliability,
      reliabilityBefore,
    );
    await confirm("teacher", missed, 409);
    const report = (await call("mod", "/api/moderation/reports")).reports.find(
      (r) => r.session_id === missed,
    );
    await call("mod", `/api/moderation/reports/${report.report_id}`, "PATCH", {
      action: "no_show",
      reason: "Reviewed the missed lesson and attendance records.",
    });
    assert.equal(
      Number((await call("learner", "/api/points")).account.available_points),
      30,
    );
    assert.equal(
      (
        await pool.query(
          "SELECT count(*)::int n FROM skilltrade.point_transactions WHERE session_id=$1",
          [missed],
        )
      ).rows[0].n,
      0,
    );
    // Concurrent requests cannot reserve the same thirty points twice.
    const requests = await Promise.all(
      [plan, { ...plan, startTime: options.slots[6].start_time }].map((body) =>
        fetch(`http://127.0.0.1:${server.address().port}/api/sessions`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-SkillTrade-Request": "1",
            Cookie: cookies.learner,
          },
          body: JSON.stringify({ ...body, bookingKind: "points" }),
        }),
      ),
    );
    assert.deepEqual(requests.map((r) => r.status).sort(), [201, 409]);
    for (const response of requests)
      if (response.status === 201) {
        const row = await response.json();
        await call(
          "learner",
          `/api/sessions/${row.session_id}/cancel`,
          "POST",
          {},
        );
      }
    // Unaccepted expired requests can be cancelled, so credits are never trapped.
    const expired = (await call('learner','/api/sessions','POST',{...plan,bookingKind:'points'},201)).session_id;
    await pool.query("UPDATE skilltrade.sessions SET start_time=now()-interval '10 days',end_time=now()-interval '10 days'+interval '1 hour' WHERE session_id=$1",[expired]);
    await call('learner',`/api/sessions/${expired}/cancel`,'POST',{});
    assert.equal(Number((await call('learner','/api/points')).account.available_points),30);
    // A short learning-only lesson spends fifteen points and earns a fractional teaching reward.
    const shortOffer = await offer(teacher, "Short photography", 30);
    const shortOptions = await call(
      "learner",
      `/api/listings/${shortOffer.listing_id}/booking-options?date=${date}`,
    );
    assert.equal(shortOptions.learningCost, 15);
    const shortSession = (
      await call(
        "learner",
        "/api/sessions",
        "POST",
        {
          listingId: shortOffer.listing_id,
          startTime: shortOptions.slots[0].start_time,
          mode: "online",
          bookingKind: "points",
        },
        201,
      )
    ).session_id;
    await call("teacher", `/api/sessions/${shortSession}/accept`, "POST", {
      meetingLink: "https://example.invalid/short",
    });
    await pool.query(
      "UPDATE skilltrade.sessions SET start_time=now()-interval '1 day',end_time=now()-interval '1 day'+interval '30 minutes' WHERE session_id=$1",
      [shortSession],
    );
    await confirm("teacher", shortSession);
    await confirm("learner", shortSession);
    assert.equal(
      (
        await pool.query(
          "SELECT amount FROM skilltrade.point_transactions WHERE session_id=$1 AND type='reward'",
          [shortSession],
        )
      ).rows[0].amount,
      "7.5",
    );
    assert.equal(
      Number((await call("learner", "/api/points")).account.available_points),
      15,
    );
    // Staff closing a missed swap also cancels its uncompleted return lesson.
    const missedSwap=(await call('learner','/api/sessions','POST',{...plan,bookingKind:'swap',returnLesson},201)).session_id;
    const missedOther=(await call('learner',`/api/sessions/${missedSwap}`)).session.partner_session_id;
    await call('teacher',`/api/sessions/${missedSwap}/accept`,'POST',{meetingLink:'https://example.invalid/swap',partnerMeetingLink:'https://example.invalid/return'});
    await pool.query("UPDATE skilltrade.sessions SET start_time=now()-interval '11 days',end_time=now()-interval '11 days'+interval '1 hour' WHERE session_id=$1",[missedSwap]);
    await call('learner',`/api/sessions/${missedSwap}/attendance/no-show`,'POST',{reason:'The teacher did not attend this swap.'});
    assert.equal((await call('teacher','/api/point-sessions')).sessions.find(row=>row.session_id===missedOther).completion_blocked,true);
    const swapReport=(await call('mod','/api/moderation/reports')).reports.find(r=>r.session_id===missedSwap);
    await call('mod',`/api/moderation/reports/${swapReport.report_id}`,'PATCH',{action:'no_show',reason:'Reviewed this missed skill swap.'});
    assert.equal((await call('learner',`/api/sessions/${missedOther}`)).session.status,'cancelled');
    assert.equal((await pool.query('SELECT count(*)::int n FROM skilltrade.point_transactions WHERE session_id IN ($1,$2)',[missedSwap,missedOther])).rows[0].n,0);
    // A pre-change points booking still spends its saved 60, not the new 30-point rate.
    await call('oldTeacher','/api/auth/login','POST',{email:'alex@example.com',password});
    await call('oldLearner','/api/auth/login','POST',{email:'sam@example.com',password});
    await pool.query("INSERT INTO skilltrade.point_transactions(to_user_id,amount,type,idempotency_key) VALUES(2,60,'grant','old-booking-test-credit')");
    await pool.query("UPDATE skilltrade.sessions SET start_time=now()+interval '14 days',end_time=now()+interval '14 days 1 hour' WHERE session_id=$1",[oldPaid]);
    await pool.query('DELETE FROM skilltrade.listing_availability WHERE listing_id=1');
    await pool.query("INSERT INTO skilltrade.listing_availability(listing_id,day_of_week,start_time,end_time) SELECT 1,n,'09:00','18:00' FROM generate_series(0,6)n");
    const oldOptions=await call('oldLearner',`/api/listings/1/booking-options?date=${date}&reschedule=${oldPaid}`);
    await call('oldLearner',`/api/sessions/${oldPaid}/reschedule`,'POST',{startTime:oldOptions.slots[0].start_time,mode:'online'});
    assert.equal(Number((await call('oldLearner',`/api/sessions/${oldPaid}`)).session.redemption_cost),60);
    await call('oldTeacher',`/api/sessions/${oldPaid}/accept`,'POST',{meetingLink:'https://example.invalid/old-price'});
    await pool.query("UPDATE skilltrade.sessions SET start_time=now()-interval '90 days',end_time=now()-interval '90 days'+interval '1 hour' WHERE session_id=$1",[oldPaid]);
    await confirm('oldTeacher',oldPaid);
    await confirm('oldLearner',oldPaid);
    assert.deepEqual((await pool.query('SELECT type,amount FROM skilltrade.point_transactions WHERE session_id=$1 ORDER BY type',[oldPaid])).rows,[{type:'redemption',amount:'60.0'},{type:'reward',amount:'15.0'}]);
    // Historical bookings still transfer their original cost, without new-model rewards or redemptions.
    const historical = (await pool.query(`INSERT INTO skilltrade.sessions(listing_id,teacher_id,learner_id,start_time,end_time,mode,meeting_link,point_cost,status)
      VALUES($1,$2,$3,now()-interval '20 days',now()-interval '20 days'+interval '1 hour','online','https://example.invalid/original',15,'confirmed') RETURNING session_id`,
      [first.listing_id,teacher,learner])).rows[0].session_id;
    const beforeHistorical = Number((await call('teacher','/api/points')).account.point_balance);
    await confirm('teacher',historical);
    await confirm('learner',historical);
    await confirm('teacher',historical);
    assert.deepEqual((await pool.query('SELECT type,amount FROM skilltrade.point_transactions WHERE session_id=$1',[historical])).rows,[{type:'session',amount:'15.0'}]);
    assert.equal(Number((await call('teacher','/api/points')).account.point_balance),beforeHistorical+15);
    assert.equal(Number((await call('learner','/api/points')).account.available_points),0);
    assert.equal(
      (
        await pool.query(
          "SELECT count(*)::int n FROM skilltrade.point_balance_audit WHERE point_balance<>ledger_balance",
        )
      ).rows[0].n,
      0,
    );
  },
);
