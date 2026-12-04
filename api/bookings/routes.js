const { teachingListings } = require('../exchanges/listings');
const { prepareReturnLesson, acceptSwap } = require('../exchanges/booking');
const { learningCost, availablePoints, checkReturnLesson } = require('../exchanges/helpers');
const { pointCost } = require('../points/pricing');
const validId = id => typeof id === 'string' && /^[1-9]\d{0,18}$/.test(id) && BigInt(id) <= 9223372036854775807n;
function fail(status, message) { throw Object.assign(new Error(message), { status }); }
async function bodyFrom(req, fields) {
  let raw = ''; let size = 0;
  for await (const chunk of req) { size += Buffer.byteLength(chunk); if (size > 10000) fail(413, 'Request is too large.'); raw += chunk; }
  let data; try { data = JSON.parse(raw); } catch { fail(400, 'Send valid booking details.'); }
  if (!data || typeof data !== 'object' || Array.isArray(data) || Object.keys(data).some(key => !fields.includes(key))) fail(400, 'Unsupported booking fields.');
  return data;
}
function createBookingRoutes({ pool, authenticate, isProtectedWrite }) {
  async function listingInfo(client, id, cancelling = false) {
    const result = await client.query(`SELECT l.*, u.name AS teacher_name,
      CASE WHEN settings.timezone LIKE '%/%' THEN settings.timezone ELSE 'America/Edmonton' END AS timezone
      FROM skilltrade.skill_listings l JOIN skilltrade.users u ON u.user_id=l.teacher_id
      LEFT JOIN skilltrade.settings settings ON settings.user_id=u.user_id
      WHERE l.listing_id=$1 AND ($2 OR (l.status='active' AND u.account_status='active'))`, [id, cancelling]);
    if (!result.rows.length) fail(404, 'This listing is unavailable.');
    const listing = result.rows[0];
    if (!cancelling && Number(listing.point_cost) !== pointCost(listing.duration_minutes)) fail(409, 'This listing needs its price updated to 15 points per hour before booking.');
    return listing;
  }
  async function slotsFor(client, listing, userId, date, excludeSession = null) {
    // Weekly offers and dated availability use the same timezone and conflict checks.
    const weekly = (await client.query("SELECT to_regclass('skilltrade.listing_availability') AS name")).rows[0].name;
    const intervals = `SELECT start_time, end_time FROM skilltrade.availability_intervals
      WHERE user_id=$1 AND kind='available'
      ${weekly ? `UNION ALL SELECT ($2::date + start_time) AT TIME ZONE $3, ($2::date + end_time) AT TIME ZONE $3
      FROM skilltrade.listing_availability WHERE listing_id=$5 AND day_of_week=extract(isodow FROM $2::date)::int-1` : ''}`;
    const result = await client.query(`WITH offers AS (${intervals}), candidates AS (
      SELECT DISTINCT slot FROM offers CROSS JOIN LATERAL generate_series(
        greatest(start_time, $2::date::timestamp AT TIME ZONE $3),
        least(end_time, ($2::date+1)::timestamp AT TIME ZONE $3)-make_interval(mins=>$4), interval '30 minutes') slot
    ) SELECT slot AS start_time, slot+make_interval(mins=>$4) AS end_time FROM candidates
      WHERE $5::bigint IS NOT NULL AND slot > now() AND (slot AT TIME ZONE $3)::date=$2::date
      AND NOT EXISTS(SELECT 1 FROM skilltrade.sessions s WHERE s.status IN ('requested','confirmed','disputed')
        AND ($7::bigint IS NULL OR s.session_id<>$7) AND (s.teacher_id IN ($1,$6) OR s.learner_id IN ($1,$6))
        AND tstzrange(s.start_time,s.end_time) && tstzrange(slot,slot+make_interval(mins=>$4)))
      AND NOT EXISTS(SELECT 1 FROM skilltrade.availability_intervals a WHERE a.user_id IN ($1,$6) AND a.kind='busy'
        AND tstzrange(a.start_time,a.end_time) && tstzrange(slot,slot+make_interval(mins=>$4))) ORDER BY slot`,
    [listing.teacher_id, date, listing.timezone, listing.duration_minutes, listing.listing_id, userId, excludeSession]);
    return result.rows;
  }
  const sessionQuery = `SELECT s.*, l.title, l.image_url, l.category_id, c.name AS category, teacher.name AS teacher_name, learner.name AS learner_name,
    location.location_name, coalesce(s.meeting_instructions,location.meeting_instructions) AS instructions,
    CASE WHEN coalesce(teacher_settings.show_reliability,true) THEN teacher_stats.reliability END AS teacher_reliability,
    CASE WHEN coalesce(learner_settings.show_reliability,true) THEN learner_stats.reliability END AS learner_reliability,
    coalesce(exchange.kind,'legacy') AS booking_kind, exchange.partner_session_id, exchange.redemption_cost, partner_listing.title AS partner_title, partner_session.start_time AS partner_start, partner_session.status AS partner_status, partner_session.mode AS partner_mode,
    CASE WHEN s.teacher_id=$1 THEN 'teaching' ELSE 'learning' END AS your_role,
    s.status='requested' AND CASE WHEN EXISTS(SELECT 1 FROM skilltrade.session_changes ch WHERE ch.session_id=s.session_id AND ch.type='reschedule' AND ch.status='pending')
    THEN (SELECT ch.requested_by FROM skilltrade.session_changes ch WHERE ch.session_id=s.session_id AND ch.type='reschedule' AND ch.status='pending' ORDER BY ch.change_id DESC LIMIT 1)<>$1
    ELSE CASE WHEN exchange.kind='swap' THEN exchange.requested_by<>$1 ELSE s.teacher_id=$1 END END AS can_accept
    FROM skilltrade.sessions s LEFT JOIN skilltrade.session_exchanges exchange USING(session_id) JOIN skilltrade.skill_listings l ON l.listing_id=s.listing_id
    LEFT JOIN skilltrade.sessions partner_session ON partner_session.session_id=exchange.partner_session_id
    LEFT JOIN skilltrade.skill_listings partner_listing ON partner_listing.listing_id=partner_session.listing_id
    JOIN skilltrade.categories c ON c.category_id=l.category_id
    JOIN skilltrade.users teacher ON teacher.user_id=s.teacher_id JOIN skilltrade.users learner ON learner.user_id=s.learner_id
    LEFT JOIN skilltrade.user_reliability teacher_stats ON teacher_stats.user_id=s.teacher_id
    LEFT JOIN skilltrade.user_reliability learner_stats ON learner_stats.user_id=s.learner_id
    LEFT JOIN skilltrade.settings teacher_settings ON teacher_settings.user_id=s.teacher_id
    LEFT JOIN skilltrade.settings learner_settings ON learner_settings.user_id=s.learner_id
    LEFT JOIN skilltrade.locations location ON location.location_id=s.location_id
    WHERE (s.teacher_id=$1 OR s.learner_id=$1)`;
  return async function handleBookingRequest(req, res, url) {
    const pathname = url.pathname;
    const notificationList = pathname === '/api/notifications';
    const ownListings = pathname === '/api/teaching-listings';
    const options = /^\/api\/listings\/([^/]+)\/booking-options$/.exec(pathname);
    const one = /^\/api\/sessions\/([^/]+)$/.exec(pathname);
    const action = /^\/api\/sessions\/([^/]+)\/(accept|cancel|reschedule)$/.exec(pathname);
    if (!ownListings && !options && !one && !action && pathname !== '/api/sessions' && !notificationList) return false;
    function send(status, data) { res.writeHead(status, {'Content-Type':'application/json','Cache-Control':'no-store'}); res.end(JSON.stringify(data)); }
    if ((ownListings || options || one || notificationList) ? req.method !== 'GET' : action ? req.method !== 'POST' : !['GET','POST'].includes(req.method)) {
      res.setHeader('Allow', ownListings || options || one || notificationList ? 'GET' : action ? 'POST' : 'GET, POST'); send(405,{error:'Unsupported booking method.'}); return true;
    }
    let client; let transaction = false;
    try {
      const user = await authenticate(req);
      if (!user || !validId(user.userId)) fail(401,'Please log in to manage sessions.');
      const id = options?.[1] || one?.[1] || action?.[1];
      if (id && !validId(id)) fail(400,'A database ID is required.');
      if (req.method === 'POST' && !isProtectedWrite(req)) fail(403,'Submit this action from SkillTrade.');
      client = await pool.connect(); let data; let status = 200;
      if (notificationList) {
        const result = await client.query(`SELECT notification_id,session_id,type,message,scheduled_at,read_at
          FROM skilltrade.notifications WHERE user_id=$1 AND scheduled_at<=now()
          ORDER BY scheduled_at DESC,notification_id DESC LIMIT 100`,[user.userId]);
        data = { notifications: result.rows };
      } else if (ownListings) {
        data = {listings:await teachingListings(client,user.userId)};
      } else if (options) {
        const date = url.searchParams.get('date');
        if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0,10)!==date) fail(400,'Choose a valid date.');
        const listing = await listingInfo(client,id);
        const locations = await client.query(`SELECT p.location_id,p.location_name,p.meeting_instructions FROM skilltrade.locations p
          JOIN skilltrade.listing_locations ll ON ll.location_id=p.location_id WHERE ll.listing_id=$1 ORDER BY p.location_id`,[id]);
        const excludeId = url.searchParams.get('reschedule');
        if (excludeId && !validId(excludeId)) fail(400,'Invalid reschedule session.');
        // Only participants may exclude their own session from availability calculations.
        if (excludeId && !(await client.query('SELECT session_id FROM skilltrade.sessions WHERE session_id=$1 AND listing_id=$2 AND (teacher_id=$3 OR learner_id=$3)',[excludeId,id,user.userId])).rows.length) fail(404,'Session not found.');
        let learnerId = user.userId;
        const swapWith = url.searchParams.get('swapWith');
        if (swapWith) {
          if (!validId(swapWith) || String(listing.teacher_id)!==user.userId) fail(403,'Choose your own listing for the return lesson.');
          learnerId = String((await listingInfo(client,swapWith)).teacher_id);
          if (learnerId===user.userId) fail(400,'Choose another teacher.');
        }
        const swapOffers = await teachingListings(client,user.userId);
        data = { listing, locations: locations.rows, slots: await slotsFor(client,listing,learnerId,date,excludeId), timezone:listing.timezone,
          swapOffers, learningCost:listing.is_community ? 0 : learningCost(listing.duration_minutes), availablePoints:await availablePoints(client,user.userId) };
      } else if (req.method === 'GET') {
        const result = await client.query(sessionQuery+(one?' AND s.session_id=$2':'')+' ORDER BY s.start_time DESC LIMIT 200',one?[user.userId,id]:[user.userId]);
        if (one && !result.rows.length) fail(404,'Session not found for this account.');
        data = one ? {session:result.rows[0]} : {sessions:result.rows};
      } else {
        const fields = action?.[2] === 'accept' ? ['meetingLink','partnerMeetingLink'] : action?.[2] === 'cancel' ? [] : ['listingId','startTime','mode','locationId','bookingKind','returnLesson'];
        const body = await bodyFrom(req,fields);
        await client.query('BEGIN'); transaction = true;
        let oldSession;
        if (action) {
          oldSession=(await client.query('SELECT * FROM skilltrade.sessions WHERE session_id=$1 AND (teacher_id=$2 OR learner_id=$2)',[id,user.userId])).rows[0];
          if (!oldSession) fail(404,'Session not found for this account.');
        }
        const listingId = oldSession?.listing_id || body.listingId;
        if (!validId(String(listingId || ''))) fail(400,'Choose a listing.');
        const listing = await listingInfo(client,String(listingId),action?.[2]==='cancel');
        const learnerId = oldSession?.learner_id || user.userId;
        if (String(listing.teacher_id) === String(learnerId)) fail(400,'You cannot book your own listing.');
        const participants=await client.query(`SELECT user_id,name,point_balance,account_status FROM skilltrade.users
          WHERE user_id IN ($1,$2) ORDER BY user_id FOR UPDATE`,[listing.teacher_id,learnerId]);
        if (participants.rows.length!==2 || (action?.[2]!=='cancel' && participants.rows.some(p=>p.account_status!=='active'))) fail(409,'Both participants must have active accounts.');
        await client.query('SELECT listing_id FROM skilltrade.skill_listings WHERE listing_id=$1 FOR SHARE',[listingId]);
        if (oldSession) {
          oldSession=(await client.query('SELECT *,start_time>now() AS future FROM skilltrade.sessions WHERE session_id=$1 FOR UPDATE',[id])).rows[0];
          if (!['requested','confirmed'].includes(oldSession.status)) fail(409,'This session can no longer be changed.');
          if (!oldSession.future && !(action?.[2]==='cancel' && oldSession.status==='requested')) fail(409,'This session has already started.');
        }
        const exchange = oldSession ? (await client.query('SELECT * FROM skilltrade.session_exchanges WHERE session_id=$1',[id])).rows[0] : null;
        if (oldSession && (body.bookingKind || body.returnLesson)) fail(400,'Rescheduling cannot change how a session is paid for.');
        if (exchange?.kind==='swap' && action?.[2]==='reschedule') fail(409,'Cancel the unstarted swap and propose new times for both lessons.');
        if (action?.[2]==='cancel') {
          if(exchange?.kind==='swap') {
            const partner=(await client.query('SELECT * FROM skilltrade.sessions WHERE session_id=$1 FOR UPDATE',[exchange.partner_session_id])).rows[0];
            if(!['requested','confirmed','cancelled'].includes(partner.status) || (partner.status==='confirmed' && new Date(partner.start_time)<=new Date())) fail(409,'This swap has already started. Use attendance reporting or contact support.');
            await client.query("UPDATE skilltrade.sessions SET status='cancelled' WHERE session_id=$1 AND status IN ('requested','confirmed')",[partner.session_id]);
          }
          await client.query("UPDATE skilltrade.sessions SET status='cancelled' WHERE session_id=$1",[id]);
          await client.query("UPDATE skilltrade.session_changes SET status='rejected',resolved_at=now() WHERE session_id=$1 AND status='pending'",[id]);
          const cancelledBy = participants.rows.find(participant => String(participant.user_id) === user.userId).name;
          const recipientId = String(oldSession.teacher_id) === user.userId ? oldSession.learner_id : oldSession.teacher_id;
          await client.query(`INSERT INTO skilltrade.notifications(user_id,session_id,type,message,scheduled_at,sent_at)
            VALUES($1,$2,'session_cancelled',$3,now(),now())`,
          [recipientId,id,`${cancelledBy} cancelled your ${listing.title} session.`]);
          data={session_id:id,message:'Session cancelled. No points were charged.'};
        } else if (action?.[2]==='accept') {
          if(exchange?.kind==='swap') {
            await acceptSwap(client, oldSession, exchange, user.userId, body);
            await client.query('COMMIT');transaction=false;send(200,{session_id:id,message:'Both swap lessons are confirmed.'});return true;
          }
          if(exchange?.kind==='points' && await availablePoints(client,String(learnerId))<0) fail(409,'The reserved points are no longer available.');
          const change=(await client.query("SELECT requested_by FROM skilltrade.session_changes WHERE session_id=$1 AND type='reschedule' AND status='pending' ORDER BY change_id DESC LIMIT 1",[id])).rows[0];
          if (change ? String(change.requested_by)===user.userId : String(oldSession.teacher_id)!==user.userId) fail(403,'Only the other participant can accept this request.');
          let link=oldSession.meeting_link;
          if (oldSession.mode==='online') {
            try { const parsed=new URL(body.meetingLink || link); if(parsed.protocol!=='https:' || parsed.href.length>2000) throw Error(); link=parsed.href; }
            catch {fail(400,'Provide an HTTPS meeting link for this online session.');}
          }
          if(oldSession.status==='confirmed') data={session_id:id,message:'Session is already confirmed.'};
          else {
            const conflicts=await client.query(`SELECT session_id FROM skilltrade.sessions WHERE session_id<>$1 AND status IN ('requested','confirmed','disputed')
              AND (teacher_id IN ($2,$3) OR learner_id IN ($2,$3)) AND tstzrange(start_time,end_time) && tstzrange($4,$5)`,[id,oldSession.teacher_id,oldSession.learner_id,oldSession.start_time,oldSession.end_time]);
            if(conflicts.rows.length) fail(409,'A participant is no longer available at that time.');
            const busy=await client.query("SELECT slot_id FROM skilltrade.availability_intervals WHERE user_id IN ($1,$2) AND kind='busy' AND tstzrange(start_time,end_time) && tstzrange($3,$4)",[oldSession.teacher_id,oldSession.learner_id,oldSession.start_time,oldSession.end_time]);
            if(busy.rows.length)fail(409,'A participant has marked this time as busy.');
            await client.query("UPDATE skilltrade.sessions SET status='confirmed',meeting_link=$1 WHERE session_id=$2",[link,id]);
            await client.query("UPDATE skilltrade.session_changes SET status='accepted',resolved_at=now() WHERE session_id=$1 AND type='reschedule' AND status='pending'",[id]);
            data={session_id:id,message:'Session confirmed.'};
          }
        } else {
          if (!['online','in_person'].includes(body.mode) || (listing.session_mode!=='both' && listing.session_mode!==body.mode)) fail(400,'Choose an offered session format.');
          if (typeof body.startTime!=='string' || !/(Z|[+-]\d{2}:\d{2})$/.test(body.startTime) || !Number.isFinite(Date.parse(body.startTime))) fail(400,'Choose an available time.');
          const start=new Date(body.startTime).toISOString();
          let locationId=null,instructions=null;
          if(body.mode==='in_person'){
            if(!validId(body.locationId))fail(400,'Choose a teacher-approved meeting place.');
            const place=(await client.query(`SELECT p.location_id,p.meeting_instructions FROM skilltrade.locations p JOIN skilltrade.listing_locations ll ON ll.location_id=p.location_id
              WHERE ll.listing_id=$1 AND p.location_id=$2`,[listingId,body.locationId])).rows[0];
            if(!place)fail(400,'Choose a teacher-approved meeting place.');locationId=place.location_id;instructions=place.meeting_instructions;
          }
          if(!oldSession){
            const duplicate=(await client.query(`SELECT session_id,mode,location_id FROM skilltrade.sessions
              WHERE listing_id=$1 AND learner_id=$2 AND start_time=$3 AND status IN ('requested','confirmed','disputed')`,[listingId,user.userId,start])).rows[0];
            if(duplicate){
              const duplicateExchange=(await client.query('SELECT * FROM skilltrade.session_exchanges WHERE session_id=$1',[duplicate.session_id])).rows[0];
              if(duplicateExchange?.kind!==(body.bookingKind || (listing.is_community ? 'community' : 'points')))fail(409,'A request already exists with different exchange terms.');
              if(duplicateExchange?.kind==='swap') {
                const linked=(await client.query('SELECT * FROM skilltrade.sessions WHERE session_id=$1',[duplicateExchange.partner_session_id])).rows[0];
                const r=body.returnLesson;
                if(!r || String(r.listingId)!==String(linked.listing_id) || !Number.isFinite(Date.parse(r.startTime))
                  || +new Date(r.startTime)!==+new Date(linked.start_time) || r.mode!==linked.mode
                  || String(r.locationId||'')!==String(linked.location_id||''))fail(409,'This time already has a swap with different return lesson details.');
              }
              if(duplicate.mode!==body.mode || String(duplicate.location_id||'')!==String(locationId||''))fail(409,'A request already exists at this time with different meeting details.');
              await client.query('COMMIT');transaction=false;send(200,{session_id:duplicate.session_id,message:'Your request is already saved.'});return true;
            }
          }
          if(oldSession && (Number(oldSession.point_cost)!==pointCost(listing.duration_minutes) || (+new Date(oldSession.end_time)-+new Date(oldSession.start_time))/60000!==listing.duration_minutes))fail(409,'This offer changed. Cancel and create a new request instead.');
          const date=(await client.query('SELECT ($1::timestamptz AT TIME ZONE $2)::date::text AS date',[start,listing.timezone])).rows[0].date;
          const slots=await slotsFor(client,listing,String(learnerId),date,oldSession?.session_id);
          if(!slots.some(slot=>new Date(slot.start_time).toISOString()===start))fail(409,'This time is no longer available. Choose another time.');
          const learner=participants.rows.find(p=>String(p.user_id)===String(learnerId));
          const kind=oldSession ? (exchange?.kind || 'legacy') : (body.bookingKind || (listing.is_community ? 'community' : 'points'));
          if(!['legacy','points','swap','community'].includes(kind) || (!oldSession && kind==='legacy'))fail(400,'Choose Skill swap or Use points.');
          if(!oldSession && (kind==='community')!==listing.is_community)fail(400,'Free community bookings require a community listing; standard listings require a swap or points.');
          if(!oldSession)await checkReturnLesson(client,user.userId);
          let needed=0;
          // Rescheduling keeps the agreed price, even if the current hourly rate changed.
          if(kind==='points') needed=oldSession ? Number(exchange.redemption_cost) : learningCost(listing.duration_minutes);
          else if(kind==='legacy') needed=pointCost(listing.duration_minutes);
          const reservedHere=exchange?.kind==='points'?Number(exchange.redemption_cost):0;
          if(await availablePoints(client,String(learnerId))+reservedHere<needed)fail(409,'The learner does not have enough available points for this request.');
          let returnPlan;
          if(!oldSession && kind==='swap')returnPlan=await prepareReturnLesson(client,body.returnLesson,listing,user.userId,start,slotsFor,listingInfo);
          else if(body.returnLesson)fail(400,'Return lesson details are only for skill swaps.');
          let saved;
          if(oldSession) saved=await client.query(`UPDATE skilltrade.sessions SET start_time=$1,end_time=$1::timestamptz+make_interval(mins=>$2),
            mode=$3,location_id=$4,meeting_instructions=$5,meeting_link=NULL,status='requested' WHERE session_id=$6 RETURNING session_id`,[start,listing.duration_minutes,body.mode,locationId,instructions,id]);
          else saved=await client.query(`INSERT INTO skilltrade.sessions(listing_id,teacher_id,learner_id,start_time,end_time,mode,location_id,meeting_instructions,point_cost,status)
            VALUES($1,$2,$3,$4,$4::timestamptz+make_interval(mins=>$5),$6,$7,$8,$9,'requested') RETURNING session_id`,[listingId,listing.teacher_id,user.userId,start,listing.duration_minutes,body.mode,locationId,instructions,pointCost(listing.duration_minutes)]);
          if(!oldSession) {
            const savedId=saved.rows[0].session_id;
            if(kind==='points' || kind==='community')await client.query("INSERT INTO skilltrade.session_exchanges(session_id,kind,requested_by,redemption_cost) VALUES($1,$2,$3,$4)",[savedId,kind,user.userId,needed]);
            else {
              const r=returnPlan;
              const second=(await client.query(`INSERT INTO skilltrade.sessions(listing_id,teacher_id,learner_id,start_time,end_time,mode,location_id,meeting_instructions,point_cost,status)
                VALUES($1,$2,$3,$4,$4::timestamptz+make_interval(mins=>$5),$6,$7,$8,$9,'requested') RETURNING session_id`,[r.listing.listing_id,user.userId,listing.teacher_id,r.start,r.listing.duration_minutes,r.mode,r.locationId,r.instructions,pointCost(r.listing.duration_minutes)])).rows[0].session_id;
              await client.query("INSERT INTO skilltrade.session_exchanges(session_id,kind,requested_by,partner_session_id,redemption_cost) VALUES($1,'swap',$3,$2,0),($2,'swap',$3,$1,0)",[savedId,second,user.userId]);
            }
          }
          if(oldSession){
            await client.query("UPDATE skilltrade.session_changes SET status='rejected',resolved_at=now() WHERE session_id=$1 AND type='reschedule' AND status='pending'",[id]);
            await client.query("INSERT INTO skilltrade.session_changes(session_id,requested_by,type,proposed_start,proposed_end,reason) VALUES($1,$2,'reschedule',$3,$3::timestamptz+make_interval(mins=>$4),'New session time proposed')",[id,user.userId,start,listing.duration_minutes]);
          }
          data={session_id:saved.rows[0].session_id,message:oldSession?'Updated request saved. The other participant must accept the new plan.':'Booking request saved. Waiting for teacher acceptance.'};status=oldSession?200:201;
        }
        await client.query('COMMIT');transaction=false;
      }
      send(status,data);
    } catch(error) {
      if(transaction)await client.query('ROLLBACK').catch(()=>{});
      if(!error.status)console.error('Booking failed:',error.code||'database error');
      send(error.status||503,{error:error.status?error.message:'Could not save or load this booking. Please refresh and try again.'});
    } finally {if(client)client.release();}
    return true;
  };
}
module.exports={createBookingRoutes};
