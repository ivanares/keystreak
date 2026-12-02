// Pure decision logic for Keystreak reminders: who gets a reminder right now, and what it says.
// Used by send.js (GitHub Actions) and by test.js. No network, no clock unless passed in.

const DAY = 864e5;
const WINDOW_MIN = 180; // if the scheduler was late, still send up to 3 h after the chosen time, never later
const DEFAULTS = { goal: 20, minDay: 5, rest: 1, remindTime: '18:00', remindLast: '21:30' };

const k2d = k => new Date(k + 'T00:00:00Z');
const d2k = d => d.toISOString().slice(0, 10);
const addDays = (k, n) => d2k(new Date(k2d(k).getTime() + n * DAY));
const weekStart = k => addDays(k, -((k2d(k).getUTCDay() + 6) % 7)); // Monday
const pkey = n => String(n || '').trim().toLowerCase();

function validTz(tz) {
  try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true; } catch (e) { return false; }
}

// Local calendar date and minutes-past-midnight for a time zone.
function localNow(tz, now = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(now).map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, min: (+p.hour) * 60 + (+p.minute) };
}

const toMin = t => { const m = /^(\d{1,2}):(\d{2})$/.exec(t || ''); return m ? (+m[1]) * 60 + (+m[2]) : null; };

function byDay(sessions) {
  const m = {};
  for (const s of sessions || []) m[s.date] = (m[s.date] || 0) + (s.minutes || 0);
  return m;
}

// Same rule as the app: up to `allow` missed days per Mon–Sun week don't break the streak,
// and not having played yet today doesn't break it either.
function currentStreak(day, todayK, minDay, allow) {
  const done = k => (day[k] || 0) >= minDay;
  const first = Object.keys(day).filter(done).sort()[0];
  if (!first) return 0;
  let cur = 0; const used = {};
  for (let k = done(todayK) ? todayK : addDays(todayK, -1); k >= first; k = addDays(k, -1)) {
    if (done(k)) { cur++; continue; }
    const w = weekStart(k);
    if ((used[w] || 0) < allow) used[w] = (used[w] || 0) + 1; else break;
  }
  return cur;
}

// The active piece (learning/polishing) that has gone longest without practice, if 7+ days.
function lonelyPiece(data, todayK) {
  const last = {}, names = {}, status = {};
  for (const s of data.sessions || []) for (const n of s.pieces || []) {
    const k = pkey(n); if (!k) continue;
    names[k] = names[k] || n.trim();
    if (!last[k] || s.date > last[k]) last[k] = s.date;
  }
  for (const p of data.pieces || []) { const k = pkey(p.name); status[k] = p.status; names[k] = p.name; }
  let best = null;
  for (const k in last) {
    const st = status[k] || 'learning';
    if (st !== 'learning' && st !== 'polishing') continue;
    const idle = Math.round((k2d(todayK) - k2d(last[k])) / DAY);
    if (idle >= 7 && (!best || idle > best.idle)) best = { name: names[k], idle };
  }
  return best;
}

function message(slot, c) {
  if (slot === 'last') {
    return c.streak > 0
      ? { title: `⏰ Your ${c.streak}-day streak ends at midnight`, body: `Even ${c.minDay} minutes at the piano keeps it alive.` }
      : { title: '⏰ Still time for the piano today', body: `${c.minDay} minutes counts. Lift the lid and play one thing.` };
  }
  if (c.streak > 0) {
    return { title: `🔥 Keep your ${c.streak}-day streak going`,
      body: c.lonely ? `${c.lonely.name} hasn’t been played in ${c.lonely.idle} days.` : `${c.goal} minutes at the piano today?` };
  }
  return { title: '🎹 Time for the piano',
    body: c.lonely ? `${c.lonely.name} misses you. Last played ${c.lonely.idle} days ago.` : `Start with ${c.minDay} minutes. That’s all it takes.` };
}

// Which reminders to send now. state = {sent: {"<device>:<slot>": "YYYY-MM-DD"}, dead: {"<device>": endpoint}}
function plan(data, state = {}, now = new Date()) {
  const s = { ...DEFAULTS, ...(data.settings || {}) };
  const sent = state.sent || {}, dead = state.dead || {}, deleted = data.deleted || {};
  const day = byDay(data.sessions);
  const jobs = [];
  for (const [id, sub] of Object.entries(data.push || {})) {
    if (!sub || !sub.endpoint || !sub.keys) continue;
    if (deleted[id] && deleted[id] >= (sub.updated || 0)) continue;
    if (dead[id] === sub.endpoint) continue; // push service said this subscription is gone
    const tz = validTz(sub.tz) ? sub.tz : 'UTC';
    const { date, min } = localNow(tz, now);
    if ((day[date] || 0) >= s.minDay) continue; // already practiced today: no nagging
    // Only the most recent slot that's due; if it was already handled today, nothing to do.
    const due = [['main', toMin(s.remindTime)], ['last', toMin(s.remindLast)]]
      .filter(([, t]) => t !== null && min >= t && min <= t + WINDOW_MIN)
      .sort((a, b) => b[1] - a[1])[0];
    if (!due) continue;
    const slot = due[0], sk = `${id}:${slot}`;
    if (sent[sk] === date) continue;
    if (slot === 'main' && s.remindLast && sent[`${id}:last`] === date) continue;
    const ctx = { streak: currentStreak(day, date, s.minDay, s.rest), goal: s.goal, minDay: s.minDay, lonely: lonelyPiece(data, date) };
    jobs.push({ id, slot, sk, date, sub, payload: { ...message(slot, ctx), tag: 'keystreak-reminder' } });
  }
  return jobs;
}

module.exports = { plan, message, currentStreak, lonelyPiece, localNow, toMin, validTz, DEFAULTS, WINDOW_MIN };
