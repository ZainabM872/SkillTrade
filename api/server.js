const http = require('node:http');
const fs = require('node:fs');
const { Pool } = require('pg');
const { createAttendanceRoutes } = require('./attendance/routes');
const { createBookingRoutes } = require('./bookings/routes');
const { pointCost } = require('./points/pricing');
const { createPointRoutes } = require('./points/routes');
const { createCommunityRoutes } = require('./community/routes');
const { createRatingRoutes } = require('./ratings/routes');
const { createRatingSessionRoutes } = require('./ratings/sessions');
const { createGoalRoutes } = require('./goals/routes');
const { createAuthRoutes, isProtectedWrite } = require('./auth/routes');

const useSsl = ['require','verify-full'].includes(process.env.PGSSLMODE);

const pool = new Pool({
  host: process.env.PGHOST || 'db',
  port: Number(process.env.PGPORT || 5432),
  database: process.env.PGDATABASE || 'skilltrade_db',
  user: process.env.PGUSER || 'postgres',
  password: process.env.PGPASSWORD_FILE
    ? fs.readFileSync(process.env.PGPASSWORD_FILE, 'utf8').trim()
    : process.env.PGPASSWORD,
  ssl: useSsl ? { rejectUnauthorized: process.env.PGSSLMODE === 'verify-full' } : false,
  connectionTimeoutMillis: 5000,
  statement_timeout: 5000,
  max: 5,
});

pool.on('error', () => console.error('Database connection lost.'));

// Frontend category keys mapped to database category names.
const CATEGORY_NAMES = {
  music: 'Music',
  sports: 'Sports & movement',
  food: 'Food & drink',
  art: 'Art',
  languages: 'Languages',
  technology: 'Technology',
  other: 'Other',
};

// Frontend weekday abbreviations mapped to database values.
const DAY_NUMBERS = {
  Mon: 0,
  Tue: 1,
  Wed: 2,
  Thu: 3,
  Fri: 4,
  Sat: 5,
  Sun: 6,
};

const MAX_BODY_BYTES = 4_000_000; // ~4 MB to accommodate base64 image uploads

function sendJson(res, status, data) {
  res.writeHead(status);
  res.end(JSON.stringify(data));
}

function readRequestBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    let byteLength = 0;

    req.on('data', (chunk) => {
      byteLength += chunk.length;
      if (byteLength > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('Request body is too large.'), { status: 413 }));
        req.destroy();
        return;
      }
      body += chunk;
    });

    req.on('end', () => {
      try {
        resolve(JSON.parse(body));
      } catch {
        reject(Object.assign(new Error('Invalid JSON request body.'), { status: 400 }));
      }
    });

    req.on('error', reject);
  });
}

function normalizeImageUrl(rawImageUrl) {
  if (rawImageUrl === undefined || rawImageUrl === null || rawImageUrl === '') {
    return { value: null };
  }
  if (typeof rawImageUrl !== 'string') {
    return { error: 'Provide a valid image URL.' };
  }
  const trimmed = rawImageUrl.trim();
  if (!trimmed) {
    return { value: null };
  }
  if (!/^https?:\/\/.+/i.test(trimmed) && !trimmed.startsWith('data:image/')) {
    return { error: 'Enter a valid http(s) image URL or image data URL.' };
  }
  return { value: trimmed };
}

// GET /api/listings
// Returns active listings for the Explore page.
async function getListings(res) {
  try {
    const result = await pool.query(`
      SELECT l.listing_id, l.title, l.description, l.difficulty, l.session_mode,
             l.duration_minutes, l.point_cost, l.is_community, l.image_url,
             u.name AS teacher_name, c.name AS category, ratings.average_rating,
             CASE WHEN coalesce(settings.show_reliability,true) THEN reliability.reliability END AS reliability,
             CASE WHEN coalesce(settings.show_reliability,true) THEN reliability.attended+reliability.no_shows END AS reliability_sessions,
             (SELECT count(*)::int FROM skilltrade.reviews rv WHERE rv.reviewee_id=u.user_id AND rv.status='visible') AS review_count
      FROM skilltrade.skill_listings l
      JOIN skilltrade.users u ON u.user_id = l.teacher_id
      JOIN skilltrade.categories c ON c.category_id = l.category_id
      LEFT JOIN skilltrade.settings settings ON settings.user_id=u.user_id
      LEFT JOIN skilltrade.user_reliability reliability ON reliability.user_id=u.user_id
      LEFT JOIN skilltrade.average_user_ratings ratings ON ratings.user_id=u.user_id
      WHERE l.status = 'active' AND u.account_status = 'active'
      ORDER BY l.listing_id
    `);

    sendJson(res, 200, result.rows);
  } catch (error) {
    console.error('Could not load listings:', error.message);
    sendJson(res, 503, {
      error: 'Listings are unavailable. Please try again.',
    });
  }
}

// POST /api/listings
// Saves a new listing, its locations, and weekly availability.
async function createListing(req, res, authUser) {
  let client;

  try {
    if (!isProtectedWrite(req)) {
      return sendJson(res, 403, { error: 'Publish through SkillTrade.' });
    }
    const body = await readRequestBody(req);

    const {
      title,
      description,
      category,
      difficulty,
      experience_level,
      format,
      duration_minutes,
      point_cost,
      availability,
      meetingLocations,
      image_url,
    } = body;

    const teacherId = Number(authUser.userId ?? authUser.user_id);

    // Validate required information.
    if (
      !Number.isInteger(teacherId) ||
      teacherId <= 0 ||
      !title?.trim() ||
      !CATEGORY_NAMES[category] ||
      !['online', 'both', 'in-person'].includes(format) ||
      !Number.isInteger(Number(duration_minutes)) ||
      Number(duration_minutes) <= 0 ||
      !availability ||
      typeof availability !== 'object' ||
      !Array.isArray(meetingLocations) ||
      (format !== 'online' && meetingLocations.length === 0)
    ) {
      return sendJson(res, 400, {
        error: 'Please provide valid listing information.',
      });
    }
    if (body.is_community !== undefined && typeof body.is_community !== 'boolean') {
      return sendJson(res, 400, { error: 'Choose a valid community session option.' });
    }

    const parsedImage = normalizeImageUrl(image_url);
    if (parsedImage.error) {
      return sendJson(res, 400, { error: parsedImage.error });
    }

    const isCommunity = body.is_community === true;
    const duration = Number(duration_minutes);
    const points = pointCost(duration);

    const sessionMode = format === 'in-person'
      ? 'in_person'
      : format;

    const categoryName = CATEGORY_NAMES[category];

    // Start a transaction so all listing data saves together.
    client = await pool.connect();
    await client.query('BEGIN');

    // Confirm the teacher exists and is active.
    const teacherResult = await client.query(
      `SELECT user_id
       FROM skilltrade.users
       WHERE user_id = $1 AND account_status = 'active'`,
      [teacherId]
    );

    if (teacherResult.rowCount === 0) {
      await client.query('ROLLBACK');
      return sendJson(res, 400, {
        error: 'The selected teacher does not exist or is inactive.',
      });
    }

    // Find the database category ID.
    const categoryResult = await client.query(
      `SELECT category_id
       FROM skilltrade.categories
       WHERE name = $1 AND active = true`,
      [categoryName]
    );

    if (categoryResult.rowCount === 0) {
      await client.query('ROLLBACK');
      return sendJson(res, 400, {
        error: 'The selected category is unavailable.',
      });
    }

    const categoryId = categoryResult.rows[0].category_id;

    // Insert the listing as active so Explore can display it.
    const listingResult = await client.query(
      `INSERT INTO skilltrade.skill_listings
        (teacher_id, category_id, title, description,
         experience_level, difficulty, session_mode,
         duration_minutes, point_cost, is_community, image_url, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'active')
       RETURNING listing_id`,
      [
        teacherId,
        categoryId,
        title.trim(),
        description?.trim() || null,
        experience_level || null,
        difficulty || null,
        sessionMode,
        duration,
        points,
        isCommunity,
        parsedImage.value,
      ]
    );

    const listingId = listingResult.rows[0].listing_id;

    // Save meeting locations and connect them to the listing.
    for (const location of meetingLocations) {
      if (!location.name?.trim()) {
        throw new Error('Every meeting location needs a name.');
      }

      const locationResult = await client.query(
        `INSERT INTO skilltrade.locations
          (created_by, location_name, meeting_instructions)
         VALUES ($1, $2, $3)
         RETURNING location_id`,
        [
          teacherId,
          location.name.trim(),
          location.details?.trim() || null,
        ]
      );

      await client.query(
        `INSERT INTO skilltrade.listing_locations
          (listing_id, location_id)
         VALUES ($1, $2)`,
        [listingId, locationResult.rows[0].location_id]
      );
    }

    // Save recurring weekly availability intervals.
    for (const [day, times] of Object.entries(availability)) {
      const dayNumber = DAY_NUMBERS[day];

      if (dayNumber === undefined || !Array.isArray(times)) {
        throw Object.assign(new Error('Invalid availability information.'), { status: 400 });
      }

      for (const time of times) {
        const start = typeof time === 'string' ? time : time?.start_time;
        const end = typeof time === 'string' ? null : time?.end_time;
        if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(start || '') || (end && !/^([01]\d|2[0-3]):[0-5]\d$/.test(end))) {
          throw Object.assign(new Error('Use valid start and end times for availability.'), { status: 400 });
        }
        const minutes = value => Number(value.slice(0,2))*60+Number(value.slice(3,5));
        const lastMinute = end ? minutes(end) : minutes(start)+duration;
        if (lastMinute <= minutes(start) || lastMinute >= 1440 || lastMinute-minutes(start)<duration) {
          throw Object.assign(new Error('Availability must fit a complete session within the same day.'), { status: 400 });
        }
        await client.query(`INSERT INTO skilltrade.listing_availability (listing_id,day_of_week,start_time,end_time)
          VALUES($1,$2,$3,coalesce($4::time,($3::time+make_interval(mins=>$5))::time))`,
          [listingId,dayNumber,start,end,duration]);
      }
    }

    await client.query('COMMIT');

    sendJson(res, 201, {
      message: 'Listing published successfully.',
      listing_id: listingId,
    });
  } catch (error) {
    if (client) {
      await client.query('ROLLBACK').catch(() => {});
    }

    console.error('Could not publish listing:', error.message);

    sendJson(res, error.status || 500, {
      error: error.status ? error.message : 'Could not publish your listing. Please try again.',
    });
  } finally {
    if (client) client.release();
  }
}

const { authenticate, handleAuthRequest } = createAuthRoutes({ pool });
const handleAttendanceRequest = createAttendanceRoutes({ pool, authenticate, isProtectedWrite });
const handleBookingRequest = createBookingRoutes({ pool, authenticate, isProtectedWrite });
const handlePointRequest = createPointRoutes({ pool, authenticate, isProtectedWrite });
const handleCommunityRequest = createCommunityRoutes({ pool, authenticate, isProtectedWrite });
const handleRatingRequest = createRatingRoutes({ pool, authenticate, isProtectedWrite });
const handleRatingSessionRequest = createRatingSessionRoutes({ pool, authenticate });
const handleGoalRequest = createGoalRoutes({ pool, authenticate, isProtectedWrite });

const server = http.createServer(async (req, res) => {
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');

  const url = new URL(req.url, 'http://localhost');

  if (url.pathname === '/api/health' && req.method === 'GET') {
    try { await pool.query('SELECT 1'); sendJson(res,200,{status:'ok'}); }
    catch { sendJson(res,503,{status:'unavailable'}); }
    return;
  }

  if (await handleAuthRequest(req, res, url.pathname)) return;
  if (await handleGoalRequest(req, res, url.pathname)) return;
  if (await handleRatingSessionRequest(req, res, url.pathname)) return;
  if (await handleRatingRequest(req, res, url.pathname)) return;
  if (await handleCommunityRequest(req, res, url.pathname)) return;
  if (await handlePointRequest(req, res, url.pathname)) return;
  if (await handleAttendanceRequest(req, res, url.pathname)) return;
  if (await handleBookingRequest(req, res, url)) return;

  if (url.pathname === '/api/listings' && req.method === 'GET') {
    return getListings(res);
  }

  if (url.pathname === '/api/listings' && req.method === 'POST') {
    const user = await requireAuth(req, res);
    if (!user) return;
    return createListing(req, res, user);
  }

  sendJson(res, 404, { error: 'Not found.' });
});

// Add only our login-session table; existing tables and records are left unchanged.
pool.query(fs.readFileSync(require('node:path').join(__dirname, 'auth/schema.sql'), 'utf8'))
  .then(() => server.listen(Number(process.env.PORT || 3001), '0.0.0.0', () => {
    console.log('SkillTrade API is running.');
  }))
  .catch(error => {
    console.error('Could not prepare login sessions:', error.message);
    pool.end();
    process.exitCode = 1;
  });

process.on('SIGTERM', () => {
  server.close(() => pool.end());
});

async function requireAuth(req, res) {
  const user = await authenticate(req);
  if (!user) {
    sendJson(res, 401, { error: 'Authentication required.' });
    return null;
  }
  return user;
}