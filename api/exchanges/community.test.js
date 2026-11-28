const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  http = require("node:http"),
  { spawn } = require("node:child_process");
const { Pool } = require("pg"),
  argon2 = require("argon2");

test(
  "PostgreSQL: publish and book free community sessions, completion, ratings and no-show review without points",
  { skip: !process.env.COMMUNITY_SESSIONS_TEST_DATABASE },
  async (t) => {
    const database = process.env.COMMUNITY_SESSIONS_TEST_DATABASE;
    assert.match(database, /^skilltrade_free_sessions_test_\d+$/);
    const passwordFile = path.join(__dirname, "../../secrets/db_password.txt");
    const pool = new Pool({
      host: "127.0.0.1",
      port: 3307,
      user: "postgres",
      database,
      password: fs.readFileSync(passwordFile, "utf8").trim(),
    });
    t.after(() => pool.end());
    const balances = (
      await pool.query(
        "SELECT user_id,point_balance FROM skilltrade.users ORDER BY user_id",
      )
    ).rows;
    for (let i = 0; i < 2; i++)
      await pool.query(
        fs.readFileSync(path.join(__dirname, "community-sessions.sql"), "utf8"),
      );
    for (let i = 0; i < 2; i++)
      await pool.query(fs.readFileSync(path.join(__dirname, "learning-rate.sql"), "utf8"));
    assert.deepEqual(
      (
        await pool.query(
          "SELECT user_id,point_balance FROM skilltrade.users ORDER BY user_id",
        )
      ).rows,
      balances,
    );
    const password = "Community-Test-2026!";
    const hash = await argon2.hash(password);
    await pool.query("UPDATE skilltrade.users SET password_hash=$1", [hash]);
    const learner = (
      await pool.query(
        "INSERT INTO skilltrade.users(name,email,password_hash,role) VALUES('New learner','newbie@example.invalid',$1,'student') RETURNING user_id",
        [hash],
      )
    ).rows[0].user_id;
    // Exercise the actual publisher and all API routing, not a separate fake publishing function.
    const temporary = http.createServer();
    await new Promise((r) => temporary.listen(0, "127.0.0.1", r));
    const port = temporary.address().port;
    await new Promise((r) => temporary.close(r));
    const api = spawn(process.execPath, ["server.js"], {
      cwd: path.join(__dirname, ".."),
      env: {
        ...process.env,
        PGHOST: "127.0.0.1",
        PGPORT: "3307",
        PGUSER: "postgres",
        PGDATABASE: database,
        PGPASSWORD_FILE: passwordFile,
        PGSSLMODE: "disable",
        PORT: String(port),
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let logs = "";
    api.stdout.on("data", (chunk) => (logs += chunk));
    api.stderr.on("data", (chunk) => (logs += chunk));
    t.after(async () => {
      if (api.exitCode === null) {
        const closed = new Promise((r) => api.once("exit", r));
        api.kill();
        await closed;
      }
    });
    let ready = false;
    for (let i = 0; i < 50; i++) {
      try {
        const r = await fetch(`http://127.0.0.1:${port}/api/listings`);
        if (r.ok) {
          ready = true;
          break;
        }
      } catch {}
      await new Promise((r) => setTimeout(r, 100));
    }
    assert(ready, logs);
    const cookies = {};
    async function call(actor, url, method = "GET", body, status = 200) {
      const r = await fetch(`http://127.0.0.1:${port}${url}`, {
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
      ["teacher", "alex@example.com"],
      ["learner", "newbie@example.invalid"],
      ["mod", "morgan@example.com"],
    ])
      await call(actor, "/api/auth/login", "POST", { email, password });
    const offer = {
      title: "Free guitar introduction",
      description: "A volunteer introduction for anyone.",
      category: "music",
      difficulty: "beginner",
      format: "online",
      duration_minutes: 60,
      point_cost: 999,
      availability: Object.fromEntries(
        ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((day) => [
          day,
          [{ start_time: "09:00", end_time: "17:00" }],
        ]),
      ),
      meetingLocations: [],
      is_community: true,
      teacher_id: learner,
    };
    await call(
      "teacher",
      "/api/listings",
      "POST",
      { ...offer, is_community: "true" },
      400,
    );
    const free = (await call("teacher", "/api/listings", "POST", offer, 201))
      .listing_id;
    const stored = (
      await pool.query(
        "SELECT teacher_id,is_community FROM skilltrade.skill_listings WHERE listing_id=$1",
        [free],
      )
    ).rows[0];
    assert.equal(stored.teacher_id, "1");
    assert.equal(stored.is_community, true);
    assert.equal(
      (await call("learner", "/api/listings")).find(
        (row) => row.listing_id === free,
      ).is_community,
      true,
    );
    assert.equal(
      (await call("teacher", "/api/teaching-listings")).listings.find(
        (row) => row.listing_id === free,
      ).is_community,
      true,
    );
    const standard = (
      await call(
        "teacher",
        "/api/listings",
        "POST",
        { ...offer, title: "Standard guitar", is_community: false },
        201,
      )
    ).listing_id;
    const date = new Date(Date.now() + 12 * 86400000)
      .toISOString()
      .slice(0, 10);
    const options = await call(
      "learner",
      `/api/listings/${free}/booking-options?date=${date}`,
    );
    assert.equal(options.learningCost, 0);
    assert.equal(Number(options.availablePoints), 0);
    assert.ok(options.slots.length > 4);
    const plan = {
      listingId: free,
      startTime: options.slots[0].start_time,
      mode: "online",
      bookingKind: "community",
    };
    await call(
      "learner",
      "/api/sessions",
      "POST",
      { ...plan, listingId: standard },
      400,
    );
    await call(
      "learner",
      "/api/sessions",
      "POST",
      { ...plan, bookingKind: "points" },
      400,
    );
    const booked = (await call("learner", "/api/sessions", "POST", plan, 201))
      .session_id;
    assert.equal(
      (await call("learner", "/api/sessions", "POST", plan)).session_id,
      booked,
    );
    assert.equal(
      (await call("learner", `/api/sessions/${booked}`)).session.booking_kind,
      "community",
    );
    const teacherBefore = (await call("teacher", "/api/points")).account
      .point_balance;
    const confirm = (actor, id, status = 200) =>
      call(
        actor,
        `/api/point-sessions/${id}/confirm`,
        "POST",
        { confirmed: true },
        status,
      );
    await call("teacher", `/api/sessions/${booked}/accept`, "POST", {
      meetingLink: "https://example.invalid/community",
    });
    await confirm("learner", booked, 409);
    // Later listing edits cannot change a saved free booking into a paid one.
    await pool.query(
      "UPDATE skilltrade.skill_listings SET is_community=false WHERE listing_id=$1",
      [free],
    );
    await pool.query(
      "UPDATE skilltrade.sessions SET start_time=now()-interval '22 days',end_time=now()-interval '22 days'+interval '1 hour' WHERE session_id=$1",
      [booked],
    );
    assert.equal((await confirm("teacher", booked)).settled, false);
    assert.equal((await confirm("learner", booked)).settled, true);
    await Promise.all([confirm("teacher", booked), confirm("learner", booked)]);
    assert.equal(
      (await call("learner", "/api/point-sessions")).sessions.find(
        (row) => row.session_id === booked,
      ).settled,
      true,
    );
    assert.equal(
      (await call("teacher", "/api/points")).account.point_balance,
      teacherBefore,
    );
    assert.equal(
      Number((await call("learner", "/api/points")).account.point_balance),
      0,
    );
    assert.equal(
      Number((await call("learner", "/api/points")).account.reserved_points),
      0,
    );
    assert.equal(
      (
        await pool.query(
          "SELECT count(*)::int n FROM skilltrade.point_transactions WHERE session_id=$1",
          [booked],
        )
      ).rows[0].n,
      0,
    );
    await assert.rejects(
      pool.query(
        "INSERT INTO skilltrade.point_transactions(session_id,to_user_id,amount,type,idempotency_key) VALUES($1,1,15,'reward','forged-community-reward')",
        [booked],
      ),
      /Reward must match/,
    );
    await call("learner", `/api/sessions/${booked}/rating`, "PUT", {
      rating: 5,
      comment: "Helpful volunteer introduction.",
    });
    assert.equal(
      (await call("learner", `/api/sessions/${booked}/rating`)).review.rating,
      5,
    );
    // A free offer cannot be a reciprocal teaching obligation.
    const own = (
      await call(
        "learner",
        "/api/listings",
        "POST",
        { ...offer, title: "Learner volunteer offer" },
        201,
      )
    ).listing_id;
    const standardOptions = await call(
      "learner",
      `/api/listings/${standard}/booking-options?date=${date}`,
    );
    await call(
      "learner",
      "/api/sessions",
      "POST",
      {
        listingId: standard,
        startTime: standardOptions.slots[0].start_time,
        mode: "online",
        bookingKind: "swap",
        returnLesson: {
          listingId: own,
          startTime: standardOptions.slots[4].start_time,
          mode: "online",
        },
      },
      400,
    );
    await pool.query(
      "UPDATE skilltrade.skill_listings SET is_community=true WHERE listing_id=$1",
      [free],
    );
    const fresh = (await call("learner", "/api/sessions", "POST", plan, 201))
      .session_id;
    await call("learner", `/api/sessions/${fresh}/cancel`, "POST", {});
    assert.equal(
      (await call("learner", `/api/sessions/${fresh}`)).session.status,
      "cancelled",
    );
    const missed = (await call("learner", "/api/sessions", "POST", plan, 201))
      .session_id;
    await call("teacher", `/api/sessions/${missed}/accept`, "POST", {
      meetingLink: "https://example.invalid/missed-free",
    });
    await pool.query(
      "UPDATE skilltrade.sessions SET start_time=now()-interval '23 days',end_time=now()-interval '23 days'+interval '1 hour' WHERE session_id=$1",
      [missed],
    );
    await call(
      "learner",
      `/api/sessions/${missed}/attendance/no-show`,
      "POST",
      { reason: "The volunteer teacher did not attend." },
    );
    await confirm("learner", missed, 409);
    const report = (await call("mod", "/api/moderation/reports")).reports.find(
      (row) => row.session_id === missed,
    );
    await call("mod", `/api/moderation/reports/${report.report_id}`, "PATCH", {
      action: "no_show",
      reason: "Reviewed the missed community session.",
    });
    assert.equal(
      (await call("learner", `/api/sessions/${missed}`)).session.status,
      "cancelled",
    );
    assert.equal(
      Number((await call("learner", "/api/points")).account.available_points),
      0,
    );
    assert.equal(
      (await call("teacher", "/api/points")).account.point_balance,
      teacherBefore,
    );
    // Standard points bookings and swaps still work with the community migration installed.
    await pool.query(
      "INSERT INTO skilltrade.point_transactions(to_user_id,amount,type,idempotency_key) VALUES($1,30,'grant','standard-regression-fixture')",
      [learner],
    );
    const paid = (
      await call(
        "learner",
        "/api/sessions",
        "POST",
        { ...plan, listingId: standard, bookingKind: "points" },
        201,
      )
    ).session_id;
    await call("teacher", `/api/sessions/${paid}/accept`, "POST", {
      meetingLink: "https://example.invalid/standard",
    });
    await pool.query(
      "UPDATE skilltrade.sessions SET start_time=now()-interval '24 days',end_time=now()-interval '24 days'+interval '1 hour' WHERE session_id=$1",
      [paid],
    );
    await confirm("teacher", paid);
    await confirm("learner", paid);
    assert.equal(
      Number((await call("teacher", "/api/points")).account.point_balance),
      Number(teacherBefore) + 15,
    );
    assert.equal(
      Number((await call("learner", "/api/points")).account.point_balance),
      0,
    );
    const returnOffer = (
      await call(
        "learner",
        "/api/listings",
        "POST",
        { ...offer, title: "Standard return lesson", is_community: false },
        201,
      )
    ).listing_id;
    const swap = (
      await call(
        "learner",
        "/api/sessions",
        "POST",
        {
          ...plan,
          listingId: standard,
          bookingKind: "swap",
          returnLesson: {
            listingId: returnOffer,
            startTime: standardOptions.slots[4].start_time,
            mode: "online",
          },
        },
        201,
      )
    ).session_id;
    await call("teacher", `/api/sessions/${swap}/accept`, "POST", {
      meetingLink: "https://example.invalid/one",
      partnerMeetingLink: "https://example.invalid/two",
    });
    await call("learner", `/api/sessions/${swap}/cancel`, "POST", {});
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
