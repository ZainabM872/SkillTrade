const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {Pool}=require('pg'),argon2=require('argon2');
const {createAuthRoutes,isProtectedWrite}=require('../auth/routes');
const {createBookingRoutes}=require('./routes');
const {createPointRoutes}=require('../points/routes');
const {createRatingRoutes}=require('../ratings/routes');
test('PostgreSQL: real booking IDs, acceptance, rescheduling, cancellation, settlement and saved reviews',{skip:!process.env.BOOKING_TEST_DATABASE},async t=>{
 assert.match(process.env.BOOKING_TEST_DATABASE,/^skilltrade_bookings_test_\d+$/);
 const pool=new Pool({host:'127.0.0.1',port:3307,user:'postgres',database:process.env.BOOKING_TEST_DATABASE,password:fs.readFileSync(path.join(__dirname,'../../secrets/db_password.txt'),'utf8').trim()});t.after(()=>pool.end());
 await pool.query("INSERT INTO skilltrade.point_transactions(to_user_id,amount,type,idempotency_key) VALUES(2,120,'grant','booking-test-funding')");
 const password='isolated-booking-test';await pool.query('UPDATE skilltrade.users SET password_hash=$1',[await argon2.hash(password)]);
 const listing=(await pool.query("INSERT INTO skilltrade.skill_listings(teacher_id,category_id,title,description,difficulty,session_mode,duration_minutes,point_cost,status) VALUES(1,1,'Booking test','Real availability','Beginner','online',30,999,'active') RETURNING listing_id,point_cost")).rows[0];
 assert.equal(Number(listing.point_cost),7.5); // Database overrides a forged listing price too.
 await pool.query("INSERT INTO skilltrade.listing_availability(listing_id,day_of_week,start_time,end_time) SELECT $1,n,'09:00','17:00' FROM generate_series(0,6)n",[listing.listing_id]);
 // Existing start-only weekly schedules migrate without losing their saved offers.
 await pool.query('ALTER TABLE skilltrade.listing_availability DROP COLUMN end_time CASCADE');
 await pool.query(fs.readFileSync(path.join(__dirname,'schema.sql'),'utf8'));
 assert.equal((await pool.query("SELECT count(*)::int n FROM skilltrade.listing_availability WHERE listing_id=$1 AND end_time='09:30'::time",[listing.listing_id])).rows[0].n,7);
 await pool.query("UPDATE skilltrade.listing_availability SET end_time='17:00' WHERE listing_id=$1",[listing.listing_id]);
 const auth=createAuthRoutes({pool});const deps={pool,authenticate:auth.authenticate,isProtectedWrite};const booking=createBookingRoutes(deps),points=createPointRoutes(deps),ratings=createRatingRoutes(deps);
 const server=http.createServer(async(req,res)=>{const u=new URL(req.url,'http://localhost');if(await auth.handleAuthRequest(req,res,u.pathname))return;if(await booking(req,res,u))return;if(await points(req,res,u.pathname))return;if(await ratings(req,res,u.pathname))return;res.writeHead(404);res.end('{}')});await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
 const cookies={};async function call(actor,url,method='GET',body,status=200){const r=await fetch(`http://127.0.0.1:${server.address().port}${url}`,{method,headers:{'Content-Type':'application/json','X-SkillTrade-Request':'1',Cookie:cookies[actor]||''},...(body?{body:JSON.stringify(body)}:{})});const data=await r.json();assert.equal(r.status,status,JSON.stringify(data));if(r.headers.has('set-cookie'))cookies[actor]=r.headers.get('set-cookie').split(';')[0];return data;}
 for(const actor of ['alex','sam','taylor'])await call(actor,'/api/auth/login','POST',{email:actor+'@example.com',password});
 const date=new Date(Date.now()+10*86400000).toISOString().slice(0,10);
 const options=await call('sam',`/api/listings/${listing.listing_id}/booking-options?date=${date}`);assert.ok(options.slots.length>2);
 const details={listingId:listing.listing_id,startTime:options.slots[0].start_time,mode:'online',locationId:null};
 await call('sam','/api/sessions','POST',{...details,point_cost:0},400);
 await call('alex','/api/sessions','POST',details,400);
 const saved=await call('sam','/api/sessions','POST',details,201);const id=saved.session_id;assert.match(id,/^\d+$/);
 assert.equal((await call('sam','/api/sessions','POST',details)).session_id,id);
 await call('taylor',`/api/sessions/${id}`,'GET',null,404);
 assert.ok((await call('alex','/api/sessions')).sessions.some(s=>s.session_id===id));
 assert.equal((await call('sam',`/api/sessions/${id}`)).session.status,'requested');
 await call('sam',`/api/sessions/${id}/accept`,'POST',{},403);
 await call('alex',`/api/sessions/${id}/accept`,'POST',{meetingLink:'http://example.com/meeting'},400);
 await call('alex',`/api/sessions/${id}/accept`,'POST',{meetingLink:'https://example.com/meeting'});
 assert.equal((await call('sam',`/api/sessions/${id}`)).session.status,'confirmed');
 await call('taylor','/api/sessions','POST',details,409); // Stale available-time selection.
 const other={...details,startTime:options.slots[2].start_time};
 await call('alex',`/api/sessions/${id}/reschedule`,'POST',other);
 await call('alex',`/api/sessions/${id}/accept`,'POST',{meetingLink:'https://example.com/new'},403);
 assert.equal((await call('sam',`/api/sessions/${id}`)).session.can_accept,true);
 await call('sam',`/api/sessions/${id}/accept`,'POST',{meetingLink:'https://example.com/new'});
 // Simulate time passing only inside this disposable database.
 await pool.query("UPDATE skilltrade.sessions SET start_time=now()-interval '2 days',end_time=now()-interval '2 days'+interval '30 minutes' WHERE session_id=$1",[id]);
 const confirm=actor=>call(actor,`/api/point-sessions/${id}/confirm`,'POST',{confirmed:true});
 assert.equal((await confirm('sam')).settled,false);assert.equal((await confirm('alex')).settled,true);
 await Promise.all([confirm('sam'),confirm('alex'),confirm('sam')]);
 assert.equal((await pool.query("SELECT count(*)::int n FROM skilltrade.point_transactions WHERE session_id=$1 AND type='reward'",[id])).rows[0].n,1);
 assert.equal(Number((await pool.query('SELECT amount FROM skilltrade.point_transactions WHERE session_id=$1 AND type=\'reward\'',[id])).rows[0].amount),7.5);
 await call('sam',`/api/sessions/${id}/rating`,'PUT',{rating:5,comment:'A helpful real session'});
 await call('sam',`/api/sessions/${id}/rating`,'PUT',{rating:4,comment:'Updated feedback'});
 assert.equal((await call('sam',`/api/sessions/${id}/rating`)).review.comment,'Updated feedback');
 assert.equal((await pool.query('SELECT count(*)::int n FROM skilltrade.reviews WHERE session_id=$1',[id])).rows[0].n,1);
 const fresh=await call('sam','/api/sessions','POST',details,201);
 // Hiding an offer must not prevent participants cancelling a saved request.
 await pool.query("UPDATE skilltrade.skill_listings SET status='hidden' WHERE listing_id=$1",[listing.listing_id]);
 await call('sam',`/api/sessions/${fresh.session_id}/cancel`,'POST',{});
 assert.equal((await call('sam',`/api/sessions/${fresh.session_id}`)).session.status,'cancelled');
 for(const actor of ['sam','alex'])assert.equal((await call(actor,'/api/sessions')).sessions.find(s=>s.session_id===fresh.session_id).status,'cancelled');
 const notifications=await call('alex','/api/notifications');
 const cancellation=notifications.notifications.find(n=>n.session_id===fresh.session_id);
 assert.equal(cancellation.type,'session_cancelled');assert.match(cancellation.message,/cancelled your Booking test session\./);
 assert.equal((await pool.query('SELECT count(*)::int n FROM skilltrade.point_balance_audit WHERE point_balance<>ledger_balance')).rows[0].n,0);
});
