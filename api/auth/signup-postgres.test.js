const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { Pool } = require('pg');
const { createAuthRoutes, isProtectedWrite } = require('./routes');
const { createBookingRoutes } = require('../bookings/routes');
const { createPointRoutes } = require('../points/routes');

// Only run against a disposable local database prepared from schema + seed.
test('PostgreSQL: welcome credit is atomic, awarded once, and funds a half-hour lesson', {
  skip: !process.env.SIGNUP_TEST_DATABASE,
}, async t => {
  assert.match(process.env.SIGNUP_TEST_DATABASE, /^skilltrade_signup_test_\d+$/);
  const pool = new Pool({ host:'127.0.0.1', port:3307, user:'postgres',
    database:process.env.SIGNUP_TEST_DATABASE,
    password:fs.readFileSync(path.join(__dirname,'../../secrets/db_password.txt'),'utf8').trim() });
  t.after(() => pool.end());
  const original = (await pool.query('SELECT user_id,point_balance FROM skilltrade.users ORDER BY user_id')).rows;
  let failSession = false;
  // Inject a login-storage failure while still using real PostgreSQL transactions.
  const authPool = {
    query: (...args) => pool.query(...args),
    async connect() {
      const client = await pool.connect();
      return {
        query(sql, values) {
          if (failSession && sql.includes('INSERT INTO skilltrade.login_sessions')) throw new Error('Simulated login storage failure');
          return client.query(sql, values);
        },
        release: () => client.release(),
      };
    },
  };
  const auth = createAuthRoutes({ pool:authPool });
  const deps = { pool, authenticate:auth.authenticate, isProtectedWrite };
  const booking = createBookingRoutes(deps), points = createPointRoutes(deps);
  const server = http.createServer(async (req,res) => {
    const url = new URL(req.url,'http://localhost');
    if (await auth.handleAuthRequest(req,res,url.pathname)) return;
    if (await booking(req,res,url)) return;
    if (await points(req,res,url.pathname)) return;
    res.writeHead(404);res.end('{}');
  });
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const cookies = {};
  async function call(actor,url,method='GET',body,status=200) {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${url}`, {
      method, headers:{'Content-Type':'application/json','X-SkillTrade-Request':'1',Cookie:cookies[actor]||''},
      ...(body ? {body:JSON.stringify(body)} : {}),
    });
    const data = await res.json();assert.equal(res.status,status,JSON.stringify(data));
    if (res.headers.has('set-cookie')) cookies[actor] = res.headers.get('set-cookie').split(';')[0];
    return data;
  }
  const password = 'Welcome-Lesson-Test-2026!';
  const signup = email => ({fullName:'Welcome learner',email,password,agreedToGuidelines:true,points:999,role:'admin'});
  const user = (await call('learner','/api/auth/signup','POST',signup('welcome@example.invalid'),201)).user;
  assert.equal(user.role,'student'); // User-supplied role and points never set privileges or the grant.
  assert.equal((await call('learner','/api/auth/me')).user.points,15);
  await call('other','/api/auth/signup','POST',signup('WELCOME@example.invalid'),409);
  await call('learner','/api/auth/logout','POST',{});
  await call('learner','/api/auth/login','POST',{email:'welcome@example.invalid',password});
  assert.equal((await call('learner','/api/points')).account.available_points,'15.0');
  const grant = (await pool.query("SELECT amount,idempotency_key FROM skilltrade.point_transactions WHERE to_user_id=$1 AND type='grant'",[user.userId])).rows;
  assert.deepEqual(grant,[{amount:'15.0',idempotency_key:`welcome-${user.userId}`}]);
  assert.equal((await call('learner','/api/points')).transactions[0].description,'Welcome points');
  // Retrying the same signup concurrently can create only one account and one grant.
  const race = await Promise.all([1,2].map(() => fetch(`http://127.0.0.1:${server.address().port}/api/auth/signup`, {
    method:'POST', headers:{'Content-Type':'application/json','X-SkillTrade-Request':'1'},
    body:JSON.stringify(signup('race@example.invalid')),
  })));
  assert.deepEqual(race.map(response=>response.status).sort(),[201,409]);
  assert.equal((await pool.query("SELECT count(*)::int n FROM skilltrade.point_transactions p JOIN skilltrade.users u ON u.user_id=p.to_user_id WHERE u.email='race@example.invalid' AND p.idempotency_key='welcome-'||u.user_id")).rows[0].n,1);
  failSession = true;
  await call('failed','/api/auth/signup','POST',signup('failed@example.invalid'),503);
  failSession = false;
  assert.equal(cookies.failed,undefined);
  assert.equal((await pool.query("SELECT count(*)::int n FROM skilltrade.users WHERE email='failed@example.invalid'")).rows[0].n,0);
  assert.equal((await pool.query("SELECT count(*)::int n FROM skilltrade.point_transactions p JOIN skilltrade.users u ON u.user_id=p.to_user_id WHERE u.email='failed@example.invalid'")).rows[0].n,0);
  assert.deepEqual((await pool.query('SELECT user_id,point_balance FROM skilltrade.users WHERE user_id=ANY($1::bigint[]) ORDER BY user_id',[original.map(row=>row.user_id)])).rows,original);
  // Publish a 30-minute lesson using another real signup, then reserve the welcome credit.
  const teacher = (await call('teacher','/api/auth/signup','POST',signup('welcome-teacher@example.invalid'),201)).user;
  const listing = (await pool.query(`INSERT INTO skilltrade.skill_listings
    (teacher_id,category_id,title,description,difficulty,session_mode,duration_minutes,point_cost,status)
    VALUES($1,1,'Half-hour welcome lesson','Test fixture','Beginner','online',30,7.5,'active') RETURNING listing_id`,[teacher.userId])).rows[0].listing_id;
  await pool.query("INSERT INTO skilltrade.listing_availability(listing_id,day_of_week,start_time,end_time) SELECT $1,n,'09:00','18:00' FROM generate_series(0,6)n",[listing]);
  const date = new Date(Date.now()+20*86400000).toISOString().slice(0,10);
  const options = await call('learner',`/api/listings/${listing}/booking-options?date=${date}`);
  assert.equal(options.learningCost,15);
  const session = (await call('learner','/api/sessions','POST',{listingId:listing,startTime:options.slots[0].start_time,mode:'online',bookingKind:'points'},201)).session_id;
  const reserved = (await call('learner','/api/points')).account;
  assert.equal(Number(reserved.reserved_points),15);assert.equal(Number(reserved.available_points),0);
  await call('teacher',`/api/sessions/${session}/accept`,'POST',{meetingLink:'https://example.invalid/welcome'});
  await pool.query("UPDATE skilltrade.sessions SET start_time=now()-interval '2 days',end_time=now()-interval '2 days'+interval '30 minutes' WHERE session_id=$1",[session]);
  await call('teacher',`/api/point-sessions/${session}/confirm`,'POST',{confirmed:true});
  await call('learner',`/api/point-sessions/${session}/confirm`,'POST',{confirmed:true});
  assert.equal(Number((await call('learner','/api/points')).account.point_balance),0);
  assert.equal(Number((await call('teacher','/api/points')).account.point_balance),22.5); // 15 welcome + 7.5 teaching.
  assert.equal((await pool.query('SELECT count(*)::int n FROM skilltrade.point_balance_audit WHERE point_balance<>ledger_balance')).rows[0].n,0);
});
