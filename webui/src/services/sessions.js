import guitarIcon from '../styles/icons/guitar.svg';
export async function sessionApi(path, method = 'GET', body) {
  const response = await fetch(path, { method, credentials:'same-origin', headers:{'Content-Type':'application/json','X-SkillTrade-Request':'1'}, ...(body?{body:JSON.stringify(body)}:{}) });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Could not load or save this session.');
  return data;
}
export function sessionFromDatabase(row) {
  const teacher = {
    id: String(row.teacher_id),
    name: row.teacher_name,
    reliability:
      row.teacher_reliability == null
        ? null
        : Math.round(Number(row.teacher_reliability) * 100),
  };
  const learner = {
    id: String(row.learner_id),
    name: row.learner_name,
    reliability:
      row.learner_reliability == null
        ? null
        : Math.round(Number(row.learner_reliability) * 100),
  };
  return {
    id: String(row.session_id),
    session_id: String(row.session_id),
    listingId: String(row.listing_id),
    title: row.title,
    imageUrl: row.image_url || null,
    teacher,
    learner,
    role: row.your_role,
    otherPerson: row.your_role === 'teaching' ? learner : teacher,
    status: row.status,
    startsAt: row.start_time,
    endsAt: row.end_time,
    location: row.mode === 'online' ? 'Online' : row.location_name,
    bookingKind: row.booking_kind || 'legacy',
    linkedSessionId: row.partner_session_id,
    learningCost: row.redemption_cost,
    linkedSession: row.partner_session_id
      ? {
          id: String(row.partner_session_id),
          title: row.partner_title,
          startsAt: row.partner_start,
          status: row.partner_status,
          mode: row.partner_mode,
        }
      : null,
    mode: row.mode,
    meetingLink: row.meeting_link,
    meetingInstructions: row.instructions,
    canAccept: row.can_accept,
    durationMinutes: Math.round(
      (new Date(row.end_time) - new Date(row.start_time)) / 60000
    ),
    points: Number(row.point_cost),
    category: { id: row.category, label: row.category },
    categoryId: row.category_id,
    icon: row.category === 'Music' ? guitarIcon : null,
  };
}
export async function fetchSessions() {return (await sessionApi('/api/sessions')).sessions.map(sessionFromDatabase);}
export async function fetchSession(id) {return sessionFromDatabase((await sessionApi(`/api/sessions/${id}`)).session);}
export async function cancelSession(id) {return sessionApi(`/api/sessions/${id}/cancel`,'POST',{});}
