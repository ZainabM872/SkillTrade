const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  http = require("node:http");
const { Pool } = require("pg"),
  argon2 = require("argon2");
const { createAuthRoutes, isProtectedWrite } = require("../auth/routes");
const { createAttendanceRoutes } = require("./routes");
const { createPointRoutes } = require("../points/routes");
const { createCommunityRoutes } = require("../community/routes");
test(
  "PostgreSQL: saved arrivals, no-show review, reliability, permissions and payment protection",
  { skip: !process.env.ATTENDANCE_TEST_DATABASE },
  async (t) => {
    assert.match(
      process.env.ATTENDANCE_TEST_DATABASE,
      /^skilltrade_attendance_test_\d+$/,
    );
    const pool = new Pool({
      host: "127.0.0.1",
      port: 3307,
      user: "postgres",
      database: process.env.ATTENDANCE_TEST_DATABASE,
      password: fs
        .readFileSync(
          path.join(__dirname, "../../secrets/db_password.txt"),
          "utf8",
        )
        .trim(),
    });
    t.after(() => pool.end());
    // Migration preserves the existing view identity and records and is repeatable.
    const view = (
      await pool.query("SELECT 'skilltrade.user_reliability'::regclass::oid id")
    ).rows[0].id;
    await pool.query(
      fs.readFileSync(path.join(__dirname, "schema.sql"), "utf8"),
    );
    await pool.query(
      fs.readFileSync(path.join(__dirname, "schema.sql"), "utf8"),
    );
    assert.equal(
      (
        await pool.query(
          "SELECT 'skilltrade.user_reliability'::regclass::oid id",
        )
      ).rows[0].id,
      view,
    );
    const password = "Attendance-Test-2026!";
    await pool.query("UPDATE skilltrade.users SET password_hash=$1", [
      await argon2.hash(password),
    ]);
    const auth = createAuthRoutes({ pool }),
      deps = { pool, authenticate: auth.authenticate, isProtectedWrite };
    const attendance = createAttendanceRoutes(deps),
      points = createPointRoutes(deps),
      community = createCommunityRoutes(deps);
    const server = http.createServer(async (req, res) => {
      const p = new URL(req.url, "http://localhost").pathname;
      for (const handle of [
        auth.handleAuthRequest,
        attendance,
        points,
        community,
      ])
        if (await handle(req, res, p)) return;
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
    for (const actor of ["alex", "sam", "taylor", "morgan"])
      await call(actor, "/api/auth/login", "POST", {
        email: actor + "@example.com",
        password,
      });
    const listing = (
      await pool.query(
        "INSERT INTO skilltrade.skill_listings(teacher_id,category_id,title,description,difficulty,session_mode,duration_minutes,point_cost,status) VALUES(1,1,'Attendance test','A real saved session','Beginner','online',30,7.5,'active') RETURNING listing_id",
      )
    ).rows[0].listing_id;
    async function fixture(when) {
      return (
        await pool.query(
          `INSERT INTO skilltrade.sessions(listing_id,teacher_id,learner_id,start_time,end_time,mode,meeting_link,point_cost,status) VALUES($1,1,2,${when},${when}+interval '30 minutes','online','https://example.com/meeting',7.5,'confirmed') RETURNING session_id`,
          [listing],
        )
      ).rows[0].session_id;
    }
    const id = await fixture("now()-interval '1 minute'");
    const endpoint = `/api/sessions/${id}/attendance`;
    await call("taylor", endpoint, "GET", null, 404);
    await call("alex", endpoint + "/meetup", "POST", {}, 409);
    await call("alex", endpoint + "/arrival", "POST", { userId: "2" }, 400);
    const first = await call("alex", endpoint + "/arrival", "POST", {});
    assert.ok(first.own.arrived_at);
    assert.equal(first.own.status, "pending");
    assert.equal(
      (await call("alex", endpoint + "/arrival", "POST", {})).own.arrived_at,
      first.own.arrived_at,
    );
    assert.equal(
      (await call("sam", endpoint)).partner.arrived_at,
      first.own.arrived_at,
    );
    await call("alex", endpoint + "/meetup", "POST", {});
    assert.ok((await call("alex", endpoint)).own.met_at);
    assert.equal((await call("alex", endpoint)).own.confirmed_by, null);
    await call(
      "alex",
      endpoint + "/no-show",
      "POST",
      { reason: "They have not arrived" },
      409,
    );
    await call(
      "alex",
      `/api/point-sessions/${id}/confirm`,
      "POST",
      { confirmed: true },
      409,
    );
    const future = await fixture("now()+interval '4 days'");
    await call(
      "alex",
      `/api/sessions/${future}/attendance/arrival`,
      "POST",
      {},
      409,
    );
    // Only the test database advances its clock-relative session fixture.
    await pool.query(
      "UPDATE skilltrade.sessions SET start_time=now()-interval '2 days',end_time=now()-interval '2 days'+interval '30 minutes' WHERE session_id=$1",
      [id],
    );
    const before = (await call("sam", "/api/points")).account;
    assert.equal(
      (
        await call("alex", endpoint + "/no-show", "POST", {
          reason: "My partner did not join the session.",
        })
      ).session.status,
      "disputed",
    );
    await call("alex", endpoint + "/no-show", "POST", {
      reason: "My partner did not join the session.",
    });
    assert.equal(
      (
        await pool.query(
          "SELECT count(*)::int n FROM skilltrade.reports WHERE session_id=$1 AND reporter_id=1",
          [id],
        )
      ).rows[0].n,
      1,
    );
    assert.equal(
      (await call("sam", "/api/points")).account.reliability,
      before.reliability,
    );
    await call(
      "sam",
      `/api/point-sessions/${id}/confirm`,
      "POST",
      { confirmed: true },
      409,
    );
    const queue = (await call("morgan", "/api/moderation/reports")).reports;
    const report = queue.find((r) => r.session_id === id);
    assert.ok(report.attendance_details.participants.length === 2);
    await call(
      "alex",
      `/api/moderation/reports/${report.report_id}`,
      "PATCH",
      { action: "no_show", reason: "Reviewed the attendance records" },
      403,
    );
    await pool.query(
      "ALTER TABLE skilltrade.moderation_actions ADD CONSTRAINT attendance_audit_failure CHECK(reason<>'Force attendance audit rollback')",
    );
    await call(
      "morgan",
      `/api/moderation/reports/${report.report_id}`,
      "PATCH",
      { action: "no_show", reason: "Force attendance audit rollback" },
      503,
    );
    assert.equal((await call("alex", endpoint)).session.status, "disputed");
    assert.equal(
      (await call("sam", "/api/points")).account.reliability,
      before.reliability,
    );
    await pool.query(
      "ALTER TABLE skilltrade.moderation_actions DROP CONSTRAINT attendance_audit_failure",
    );
    await call(
      "morgan",
      `/api/moderation/reports/${report.report_id}`,
      "PATCH",
      { action: "no_show", reason: "Reviewed the attendance records" },
    );
    const after = (await call("sam", "/api/points")).account;
    assert.equal(Number(after.no_shows), Number(before.no_shows) + 1);
    assert.ok(Number(after.reliability) < Number(before.reliability));
    assert.equal(after.point_balance, before.point_balance);
    assert.equal((await call("alex", endpoint)).session.status, "cancelled");
    assert.equal(
      (
        await pool.query(
          "SELECT count(*)::int n FROM skilltrade.point_transactions WHERE session_id=$1",
          [id],
        )
      ).rows[0].n,
      0,
    );
    await call(
      "morgan",
      `/api/moderation/reports/${report.report_id}`,
      "PATCH",
      { action: "no_show", reason: "Repeat decision" },
      409,
    );
    // A dismissed report reopens completion. Meetup arrival alone never pays.
    const normal = await fixture("now()-interval '10 days'");
    const e = `/api/sessions/${normal}/attendance`;
    await call("sam", e + "/no-show", "POST", {
      reason: "Request a review of this session.",
    });
    const review = (
      await call("morgan", "/api/moderation/reports")
    ).reports.find((r) => r.session_id === normal);
    await call(
      "morgan",
      `/api/moderation/reports/${review.report_id}`,
      "PATCH",
      {
        action: "both_attended",
        reason: "Both participants confirmed they attended.",
      },
    );
    const reliabilityBefore = (await call("sam", "/api/points")).account
      .reliability;
    await call("sam", `/api/point-sessions/${normal}/confirm`, "POST", {
      confirmed: true,
    });
    assert.equal(
      (await call("sam", "/api/points")).account.reliability,
      reliabilityBefore,
    );
    assert.equal(
      (
        await call("alex", `/api/point-sessions/${normal}/confirm`, "POST", {
          confirmed: true,
        })
      ).settled,
      true,
    );
    assert.equal(
      Number(
        (
          await pool.query(
            "SELECT amount FROM skilltrade.point_transactions WHERE session_id=$1",
            [normal],
          )
        ).rows[0].amount,
      ),
      7.5,
    );
    // A completion and a no-show report racing cannot both win.
    const race = await fixture("now()-interval '30 days'");
    await call("alex", `/api/point-sessions/${race}/confirm`, "POST", {
      confirmed: true,
    });
    const raceResults = await Promise.all([
      fetch(
        `http://127.0.0.1:${server.address().port}/api/point-sessions/${race}/confirm`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-SkillTrade-Request": "1",
            Cookie: cookies.sam,
          },
          body: JSON.stringify({ confirmed: true }),
        },
      ),
      fetch(
        `http://127.0.0.1:${server.address().port}/api/sessions/${race}/attendance/no-show`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-SkillTrade-Request": "1",
            Cookie: cookies.alex,
          },
          body: JSON.stringify({ reason: "Please review attendance." }),
        },
      ),
    ]);
    assert.deepEqual(raceResults.map((r) => r.status).sort(), [200, 409]);
    const raceState = (
      await pool.query(
        "SELECT status,(SELECT count(*)::int FROM skilltrade.point_transactions p WHERE p.session_id=s.session_id) AS payments FROM skilltrade.sessions s WHERE session_id=$1",
        [race],
      )
    ).rows[0];
    assert.ok(
      (raceState.status === "completed" && raceState.payments === 1) ||
        (raceState.status === "disputed" && raceState.payments === 0),
    );
    // A moderator cannot decide their own attendance allegation.
    await pool.query(
      "UPDATE skilltrade.users SET role='moderator' WHERE user_id=1",
    );
    const ownReport = await fixture("now()-interval '40 days'");
    await call(
      "alex",
      `/api/sessions/${ownReport}/attendance/no-show`,
      "POST",
      { reason: "Please review my session." },
    );
    const own = (await call("morgan", "/api/moderation/reports")).reports.find(
      (r) => r.session_id === ownReport,
    );
    await call(
      "alex",
      `/api/moderation/reports/${own.report_id}`,
      "PATCH",
      { action: "no_show", reason: "I cannot decide my own report." },
      403,
    );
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
