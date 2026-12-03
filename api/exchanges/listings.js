// Profile and skill swaps must show the same active listings for the signed-in teacher.
async function teachingListings(client, userId) {
  const result = await client.query(
    `SELECT l.listing_id,l.title,l.description,l.difficulty,
    l.duration_minutes,l.session_mode,l.point_cost,l.is_community,
    l.image_url,l.category_id,c.name AS category
    FROM skilltrade.skill_listings l JOIN skilltrade.categories c USING(category_id)
    WHERE l.teacher_id=$1 AND l.status='active' ORDER BY l.title,l.listing_id`,
    [userId],
  );
  return result.rows;
}
module.exports = { teachingListings };