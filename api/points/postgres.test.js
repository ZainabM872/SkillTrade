const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {Pool}=require('pg'),argon2=require('argon2');
const {createAuthRoutes,isProtectedWrite}=require('../auth/routes');
const {createPointRoutes}=require('./routes');
const {createRatingRoutes}=require('../ratings/routes');
test('PostgreSQL: completion, exact-once decimal payments, balances, history and ratings', {skip:!process.env.POINTS_TEST_DATABASE},async t=>{
 assert.match(process.env.POINTS_TEST_DATABASE,/^skilltrade_points_test_\d+$/);
 const pool=new Pool({host:'127.0.0.1',port:3307,user:'postgres',database:process.env.POINTS_TEST_DATABASE,password:fs.readFileSync(path.join(__dirname,'../../secrets/db_password.txt'),'utf8').trim()});t.after(()=>pool.end());
 // Verify an old whole-point schema can migrate without losing balances or its view permissions.
 await pool.query('DROP TRIGGER IF EXISTS listing_hourly_rate ON skilltrade.skill_listings; DROP VIEW skilltrade.point_balance_audit; ALTER TABLE skilltrade.users ALTER COLUMN point_balance TYPE integer; ALTER TABLE skilltrade.point_transactions ALTER COLUMN amount TYPE integer; ALTER TABLE skilltrade.skill_listings ALTER COLUMN point_cost TYPE integer; ALTER TABLE skilltrade.sessions ALTER COLUMN point_cost TYPE integer; CREATE VIEW skilltrade.point_balance_audit AS SELECT user_id,point_balance FROM skilltrade.users; GRANT SELECT ON skilltrade.point_balance_audit TO PUBLIC');
 const before=(await pool.query('SELECT user_id,point_balance::text FROM skilltrade.users ORDER BY user_id')).rows;
 await pool.query(fs.readFileSync(path.join(__dirname,'decimal-points.sql'),'utf8'));
 await pool.query(fs.readFileSync(path.join(__dirname,'hourly-rate.sql'),'utf8'));
 // Running the migration again must also work after the rate trigger exists.
 await pool.query(fs.readFileSync(path.join(__dirname,'decimal-points.sql'),'utf8'));

 assert.deepEqual((await pool.query('SELECT user_id,trunc(point_balance)::int::text AS point_balance FROM skilltrade.users ORDER BY user_id')).rows,before);
 assert.equal((await pool.query("SELECT has_table_privilege('public','skilltrade.point_balance_audit','SELECT') AS allowed")).rows[0].allowed,true);
 const decimalColumns=(await pool.query("SELECT data_type,numeric_scale FROM information_schema.columns WHERE table_schema='skilltrade' AND ((table_name='users' AND column_name='point_balance') OR (table_name='point_transactions' AND column_name='amount') OR (table_name IN ('skill_listings','sessions') AND column_name='point_cost'))")).rows;
 assert.equal(decimalColumns.length,4);assert.ok(decimalColumns.every(column=>column.data_type==='numeric'&&column.numeric_scale===1));

 // Replacing the validation function keeps its identity, so its existing trigger
 // and permissions stay attached on databases created before this fix.
 const functionId=(await pool.query("SELECT 'skilltrade.validate_session()'::regprocedure::oid AS id")).rows[0].id;
 await pool.query(fs.readFileSync(path.join(__dirname,'../bookings/preserve-booking-terms.sql'),'utf8'));
 assert.equal((await pool.query("SELECT 'skilltrade.validate_session()'::regprocedure::oid AS id")).rows[0].id,functionId);
 const password='isolated-point-test';await pool.query('UPDATE skilltrade.users SET password_hash=$1',[await argon2.hash(password)]);
 const auth=createAuthRoutes({pool}),points=createPointRoutes({pool,authenticate:auth.authenticate,isProtectedWrite}),ratings=createRatingRoutes({pool,authenticate:auth.authenticate,isProtectedWrite});
 const server=http.createServer(async(req,res)=>{const p=new URL(req.url,'http://localhost').pathname;if(await auth.handleAuthRequest(req,res,p))return;if(await points(req,res,p))return;if(await ratings(req,res,p))return;res.writeHead(404);res.end('{}')});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const cookies={};async function call(actor,url,method='GET',body,expected=200){const r=await fetch(`http://127.0.0.1:${server.address().port}${url}`,{method,headers:{'Content-Type':'application/json','X-SkillTrade-Request':'1',Cookie:cookies[actor]||''},...(body?{body:JSON.stringify(body)}:{})});const data=await r.json();assert.equal(r.status,expected,JSON.stringify(data));if(r.headers.has('set-cookie'))cookies[actor]=r.headers.get('set-cookie').split(';')[0];return data;}
 for(const [actor,id]of[['alex',1],['sam',2],['other',3]])await call(actor,'/api/auth/login','POST',{email:(await pool.query('SELECT email FROM skilltrade.users WHERE user_id=$1',[id])).rows[0].email,password});
 const confirm=(actor,id,expected=200,body={confirmed:true})=>call(actor,`/api/point-sessions/${id}/confirm`,'POST',body,expected);
 await confirm('other','2',404);await confirm('alex','2',400,{confirmed:true,amount:1});
 const first=await confirm('alex','2');assert.equal(first.settled,false);
 assert.equal((await pool.query("SELECT count(*)::int n FROM skilltrade.point_transactions WHERE session_id=2")).rows[0].n,0);
 const second=await confirm('sam','2');assert.equal(second.settled,true);
 await Promise.all(Array.from({length:8},(_,i)=>confirm(i%2?'sam':'alex','2')));
 assert.equal((await pool.query("SELECT count(*)::int n FROM skilltrade.point_transactions WHERE session_id=2 AND type='session'")).rows[0].n,1);
 assert.equal(Number((await call('alex','/api/points')).account.point_balance),30);
 assert.equal(Number((await call('sam','/api/points')).account.point_balance),30);
 assert.ok((await call('sam','/api/points')).transactions.some(x=>x.session_id==='2'&&x.direction==='earned'));
 // Rating creation, edits, and refresh never transfer additional points.
 await call('sam','/api/sessions/2/rating','PUT',{rating:2,comment:'Saved after settlement'});
 assert.equal(Number((await call('alex','/api/points')).account.average_rating),3.5);
 await call('sam','/api/sessions/2/rating','PUT',{rating:4,comment:'Edited saved feedback'});
 assert.equal((await call('sam','/api/sessions/2/rating')).review.comment,'Edited saved feedback');
 assert.equal(Number((await call('alex','/api/points')).account.average_rating),4.5);
 assert.equal(Number((await call('alex','/api/points')).account.point_balance),30);
 await pool.query("UPDATE skilltrade.reviews SET status='hidden' WHERE session_id=2 AND reviewer_id=2");
 assert.equal(Number((await call('alex','/api/points')).account.average_rating),5);
 async function fixture(cost=7.5,when="now()-interval '10 days'",status='confirmed'){
  const listing=(await pool.query("INSERT INTO skilltrade.skill_listings(teacher_id,category_id,title,description,difficulty,session_mode,duration_minutes,point_cost,status) VALUES(1,1,'Test skill','Test session','Beginner','online',$2,$1,'active') RETURNING listing_id",[cost,cost*4])).rows[0].listing_id;
  return (await pool.query(`INSERT INTO skilltrade.sessions(listing_id,teacher_id,learner_id,start_time,end_time,mode,meeting_link,point_cost,status) VALUES($1,1,2,${when},${when}+make_interval(mins=>$4),'online','https://example.com/test',$2,$3) RETURNING session_id`,[listing,cost,status,cost*4])).rows[0].session_id;
 }
 const decimal=await fixture();await confirm('alex',decimal);await confirm('sam',decimal);
 assert.equal(Number((await call('sam','/api/points')).account.point_balance),22.5);
 assert.equal(Number((await call('alex','/api/points')).account.point_balance),37.5);
 assert.equal(Number((await pool.query('SELECT amount FROM skilltrade.point_transactions WHERE session_id=$1',[decimal])).rows[0].amount),7.5);
 const future=await fixture(7.5,"now()+interval '10 days'");await confirm('alex',future,409);
 const poor=await fixture(60,"now()-interval '20 days'");await confirm('alex',poor);await confirm('sam',poor,409);
 assert.equal((await pool.query('SELECT status FROM skilltrade.sessions WHERE session_id=$1',[poor])).rows[0].status,'confirmed');
 const noShow=await fixture(7.5,"now()-interval '30 days'");await pool.query("INSERT INTO skilltrade.attendance(session_id,user_id,status) VALUES($1,2,'no_show')",[noShow]);await confirm('alex',noShow,409);
 const rollback=await fixture(7.5,"now()-interval '40 days'");await confirm('alex',rollback);
 await pool.query("ALTER TABLE skilltrade.point_transactions ADD CONSTRAINT force_payment_failure CHECK (idempotency_key <> 'session-"+rollback+"-settled')");
 await confirm('sam',rollback,503);
 assert.equal((await pool.query('SELECT status FROM skilltrade.sessions WHERE session_id=$1',[rollback])).rows[0].status,'confirmed');
 assert.equal(Number((await call('sam','/api/points')).account.point_balance),22.5);
 await pool.query('ALTER TABLE skilltrade.point_transactions DROP CONSTRAINT force_payment_failure');await confirm('sam',rollback);
 assert.equal((await pool.query('SELECT count(*)::int n FROM skilltrade.point_balance_audit WHERE point_balance <> ledger_balance')).rows[0].n,0);
 // A listing edit must not change an existing booking's agreed payment,
 // duration or format, or block its completion and rating.
 const agreed=await fixture(7.5,"now()-interval '50 days'");
 const original=(await pool.query('SELECT * FROM skilltrade.sessions WHERE session_id=$1',[agreed])).rows[0];
 const balancesBefore=(await pool.query('SELECT user_id,point_balance FROM skilltrade.users WHERE user_id IN (1,2) ORDER BY user_id')).rows;
 await pool.query("UPDATE skilltrade.skill_listings SET duration_minutes=90,session_mode='in_person',status='hidden' WHERE listing_id=$1",[original.listing_id]);
 await confirm('alex',agreed);assert.equal((await confirm('sam',agreed)).settled,true);
 await confirm('sam',agreed);
 const unchanged=(await pool.query('SELECT * FROM skilltrade.sessions WHERE session_id=$1',[agreed])).rows[0];
 assert.equal(unchanged.mode,'online');assert.equal(Number(unchanged.point_cost),7.5);
 assert.equal(+new Date(unchanged.end_time)-+new Date(unchanged.start_time),30*60000);
 assert.equal((await pool.query('SELECT count(*)::int n FROM skilltrade.point_transactions WHERE session_id=$1',[agreed])).rows[0].n,1);
 const balancesAfter=(await pool.query('SELECT user_id,point_balance FROM skilltrade.users WHERE user_id IN (1,2) ORDER BY user_id')).rows;
 assert.equal(Number(balancesAfter[0].point_balance),Number(balancesBefore[0].point_balance)+7.5);
 assert.equal(Number(balancesAfter[1].point_balance),Number(balancesBefore[1].point_balance)-7.5);
 await call('sam',`/api/sessions/${agreed}/rating`,'PUT',{rating:5,comment:'Saved after the listing changed'});
 assert.equal((await call('sam',`/api/sessions/${agreed}/rating`)).review.rating,5);
 // Frozen terms are still protected, and new bookings still match today's offer.
 await assert.rejects(pool.query("UPDATE skilltrade.sessions SET end_time=end_time+interval '30 minutes' WHERE session_id=$1",[agreed]),/Agreed session duration/);
 await assert.rejects(pool.query('UPDATE skilltrade.sessions SET point_cost=99 WHERE session_id=$1',[agreed]),/cost cannot change/);
 await assert.rejects(pool.query("INSERT INTO skilltrade.sessions(listing_id,teacher_id,learner_id,start_time,end_time,mode,meeting_link,point_cost,status) VALUES(2,2,1,now()+interval '100 days',now()+interval '100 days 30 minutes','online','https://example.com/test',15,'requested')"),/Session length must match/);
 // A previously paid completed session is never charged again.
 await confirm('alex','1');assert.equal((await pool.query('SELECT count(*)::int n FROM skilltrade.point_transactions WHERE session_id=1')).rows[0].n,1);
});
