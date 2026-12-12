const HOSTS = {
  lucas: { name: 'Lucas Daoust' },
  mason: { name: 'Mason Mercaldi' },
  both: { name: 'Lucas Daoust and Mason Mercaldi' }
};
// Each number is a one-hour appointment start in 24-hour Eastern Time.
const START_HOURS = {
  lucas: [9, 10, 11, 12, 13, 14, 15, 16],
  mason: [9, 10, 11, 12, 13, 14, 15, 16]
};
const HOUR = 60 * 60 * 1000;
const ADVANCE = 5 * HOUR;
const WINDOW = 30 * 24 * HOUR;
const eastern = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', hourCycle: 'h23'
});

function localSlot(time, host) {
  const { year, month, day, hour } = Object.fromEntries(
    eastern.formatToParts(time).map(({ type, value }) => [type, value])
  );
  const startHour = Number(hour);
  const open = host === 'both'
    ? START_HOURS.lucas.includes(startHour) && START_HOURS.mason.includes(startHour)
    : START_HOURS[host].includes(startHour);
  return { day: [year, month, day].join('-'), open };
}

function json(data, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
}

function problem(error, status) {
  return json({ error }, status);
}

async function availability(env, host, now) {
  const first = Math.ceil((now + ADVANCE) / HOUR) * HOUR;
  const last = now + WINDOW;
  const { results } = await env.BOOKINGS_DB.prepare(
    'SELECT start FROM reservations WHERE (host = ? OR ? = \'both\') AND start >= ? AND start <= ?'
  ).bind(host, host, new Date(first).toISOString(), new Date(last).toISOString()).all();
  const booked = new Set(results.map(({ start }) => start));
  const days = {};
  for (let time = first; time <= last; time += HOUR) {
    const { day, open } = localSlot(time, host);
    const start = new Date(time).toISOString();
    if (open && !booked.has(start)) (days[day] ??= []).push(start);
  }
  return json({ days, preview: env.BOOKING_PREVIEW === '1' });
}

async function notify(env, recipientHost, data, key) {
  const time = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', dateStyle: 'full', timeStyle: 'short'
  }).format(new Date(data.start));
  const recipient = recipientHost === 'lucas' ? env.LUCAS_EMAIL : env.MASON_EMAIL;
  const hostName = HOSTS[data.host].name;
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Authorization': 'Bearer ' + env.RESEND_API_KEY,
        'Content-Type': 'application/json',
        'Idempotency-Key': key
      },
      body: JSON.stringify({
        from: env.BOOKING_FROM_EMAIL,
        to: [recipient],
        reply_to: data.email,
        subject: 'New reservation for ' + hostName,
        text: [
          'Host: ' + hostName,
          'Start: ' + time + ' Eastern Time',
          'Duration: 1 hour',
          'Booked by: ' + data.name,
          'Reply email: ' + data.email,
          'Details: ' + (data.details || 'None provided')
        ].join('\n')
      }),
      signal: AbortSignal.timeout(8000)
    });
    return response.ok;
  } catch {
    return false;
  }
}

async function reserve(request, env, now) {
  if (request.headers.get('Origin') !== new URL(request.url).origin ||
      !request.headers.get('Content-Type')?.startsWith('application/json')) {
    return problem('Submit the reservation from the booking page.', 403);
  }
  let input;
  const reader = request.body?.getReader();
  if (!reader) return problem('Enter your reservation details.', 400);
  try {
    const decoder = new TextDecoder();
    let raw = '';
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 4096) {
        await reader.cancel();
        return problem('Reservation details are too long.', 413);
      }
      raw += decoder.decode(value, { stream: true });
    }
    input = JSON.parse(raw + decoder.decode());
  } catch {
    return problem('Enter valid reservation details.', 400);
  }
  const host = input?.host;
  const start = input?.start;
  const name = typeof input?.name === 'string' ? input.name.trim() : '';
  const email = typeof input?.email === 'string' ? input.email.trim() : '';
  const details = typeof input?.details === 'string' ? input.details.trim() : '';
  if (typeof host !== 'string' || !Object.hasOwn(HOSTS, host) || !name || name.length > 100 || email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || details.length > 500 ||
      typeof start !== 'string') {
    return problem('Choose a host and enter a valid name and email.', 400);
  }
  const time = Date.parse(start);
  if (!Number.isFinite(time) || time % HOUR !== 0 || new Date(time).toISOString() !== start ||
      time > now + WINDOW) {
    return problem('Choose a time from the available appointments.', 400);
  }
  const hosts = host === 'both' ? ['lucas', 'mason'] : [host];
  const emailEnabled = Boolean(env.RESEND_API_KEY && env.BOOKING_FROM_EMAIL &&
    (!hosts.includes('lucas') || env.LUCAS_EMAIL) &&
    (!hosts.includes('mason') || env.MASON_EMAIL));

  const data = { host, start, name, email, details };
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(data)));
  const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  const db = env.BOOKINGS_DB;
  const [firstHost, lastHost] = [hosts[0], hosts.at(-1)];
  const slotOpen = localSlot(time, host).open;
  if (time >= now + ADVANCE && slotOpen) {
    await db.prepare(`
      INSERT INTO reservations (host, start, request_hash, booking_details)
      SELECT selected.host, ?, ?, ?
      FROM (SELECT ? AS host UNION SELECT ?) AS selected
      WHERE NOT EXISTS (
        SELECT 1 FROM reservations WHERE start = ? AND host IN (?, ?)
      )
    `).bind(start, hash, JSON.stringify({ name, email, details }), firstHost, lastHost,
      start, firstHost, lastHost).run();
  }
  const { results: records } = await db.prepare(
    'SELECT host, request_hash, notified FROM reservations WHERE start = ? AND host IN (?, ?)'
  ).bind(start, firstHost, lastHost).all();
  if (records.length !== hosts.length || records.some(record => record.request_hash !== hash)) {
    if (!slotOpen) return problem('That start time is no longer offered. Please choose another.', 409);
    return problem(time < now + ADVANCE ? 'Reserve at least five hours in advance.' : 'That time was just booked. Please choose another.', 409);
  }
  const notifications = emailEnabled ? await Promise.all(records.map(async record => {
    if (record.notified) return true;
    if (time <= now || !await notify(env, record.host, data, 'booking-' + record.host + '-' + hash)) return false;
    await db.prepare('UPDATE reservations SET notified = 1 WHERE host = ? AND start = ?').bind(record.host, start).run();
    return true;
  })) : [];
  return json({
    host: HOSTS[host].name,
    emailEnabled,
    notified: emailEnabled && notifications.every(Boolean),
    preview: env.BOOKING_PREVIEW === '1'
  }, 201);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    try {
      if (!env.BOOKINGS_DB) return problem('The booking service is being set up.', 503);
      if (url.pathname === '/api/availability' && request.method === 'GET') {
        const host = url.searchParams.get('host');
        if (!Object.hasOwn(HOSTS, host)) return problem('Choose a host.', 400);
        return await availability(env, host, Date.now());
      }
      if (url.pathname === '/api/reservations' && request.method === 'POST') {
        return await reserve(request, env, Date.now());
      }
      return problem('This booking endpoint is unavailable.', 404);
    } catch {
      return problem('The booking service is temporarily unavailable. Please try again.', 503);
    }
  }
};
