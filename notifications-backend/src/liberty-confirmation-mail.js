export async function resolveLibertyConfirmation(env, id, token) {
  if (!Number.isSafeInteger(id) || id < 1 || typeof token !== "string" || !/^[a-f0-9-]{36}$/.test(token)) return null;
  const booking = await env.DB.prepare(`SELECT b.date,b.start,b.finish,s.label AS space,h.name AS horse,b.user_id,b.horse_id
    FROM activity_bookings b JOIN planning_horses h ON h.id=b.horse_id JOIN spaces s ON s.slug=b.space
    WHERE b.id=? AND b.activity='liberte' AND b.confirmation_mail_status='sending' AND b.confirmation_mail_token=?`)
    .bind(id,token).first();
  if (!booking) return null;
  const {results} = await env.DB.prepare(`SELECT u.email,u.first_name AS firstName FROM users u
    WHERE u.email LIKE '%_@_%._%' AND (u.id=?1 OR (?1 IS NULL AND u.status='active' AND EXISTS(
      SELECT 1 FROM horse_owners o WHERE o.horse_id=?2 AND o.user_id=u.id))) ORDER BY u.id`)
    .bind(booking.user_id,booking.horse_id).all();
  const {date,start,finish,space,horse} = booking;
  return {date,start,finish,space,horse,recipients:results};
}

async function sendConfirmation(env, id) {
  const token = crypto.randomUUID();
  const claimed = await env.DB.prepare(`UPDATE activity_bookings SET confirmation_mail_status='sending',confirmation_mail_token=?
    WHERE id=? AND activity='liberte' AND confirmation_mail_status='queued' RETURNING id`).bind(token,id).first();
  if (!claimed) return;
  let status = "unknown";
  try {
    const response = await fetch(env.MAILER_ENDPOINT,{
      method:"POST",headers:{"content-type":"text/plain;charset=UTF-8"},
      body:JSON.stringify({type:"activity_booking_confirmation",notificationId:id,token}),
      signal:AbortSignal.timeout(25000)
    });
    const data = await response.json();
    if (response.ok && data.ok && (data.sent || data.duplicate)) status = "sent";
    else if (response.ok && data.ok && data.noRecipient) status = "no_recipient";
    else if (response.ok && data.definitelyNotSent) status = "failed";
  } catch (error) {
    console.error("Email confirmation liberté",id,error.name);
  }
  await env.DB.prepare("UPDATE activity_bookings SET confirmation_mail_status=?,confirmation_mail_token=NULL WHERE id=? AND confirmation_mail_token=?")
    .bind(status,id,token).run();
}

export async function processLibertyConfirmations(env) {
  if (!env.MAILER_ENDPOINT) return;
  const {results} = await env.DB.prepare(`SELECT id FROM activity_bookings
    WHERE confirmation_mail_status='queued' AND activity='liberte' ORDER BY id LIMIT 5`).all();
  for (const {id} of results) await sendConfirmation(env,id);
}
