// node --test reminders/test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { plan, currentStreak, lonelyPiece, localNow } = require('./logic');

const sub = (tz, extra = {}) => ({ endpoint: 'https://push.example/' + tz, keys: { p256dh: 'x', auth: 'y' }, tz, device: 'iPhone', updated: 1, ...extra });
const base = (over = {}) => ({
  settings: { goal: 20, minDay: 5, rest: 1, remindTime: '18:00', remindLast: '21:30' },
  sessions: [], deleted: {}, pieces: [], push: { dev1: sub('Europe/Copenhagen') }, ...over,
});
// 2 Dec 2026: Copenhagen is UTC+1
const at = (utc) => new Date(`2026-12-02T${utc}:00Z`);

test('local time in a zone', () => {
  assert.deepEqual(localNow('Europe/Copenhagen', at('17:05')), { date: '2026-12-02', min: 18 * 60 + 5 });
  assert.deepEqual(localNow('America/New_York', at('03:00')), { date: '2026-12-01', min: 22 * 60 });
});

test('not before the chosen time, sent just after it', () => {
  assert.equal(plan(base(), {}, at('16:55')).length, 0);
  const j = plan(base(), {}, at('17:05'));
  assert.equal(j.length, 1);
  assert.equal(j[0].slot, 'main');
  assert.equal(j[0].date, '2026-12-02');
});

test('no reminder if you already practiced enough today', () => {
  const d = base({ sessions: [{ date: '2026-12-02', minutes: 5 }] });
  assert.equal(plan(d, {}, at('17:05')).length, 0);
  const short = base({ sessions: [{ date: '2026-12-02', minutes: 3 }] }); // below "a day counts after"
  assert.equal(plan(short, {}, at('17:05')).length, 1);
});

test('never twice for the same slot on the same day', () => {
  assert.equal(plan(base(), { sent: { 'dev1:main': '2026-12-02' } }, at('17:20')).length, 0);
  assert.equal(plan(base(), { sent: { 'dev1:main': '2026-12-01' } }, at('17:20')).length, 1);
});

test('last call after the main one; main not re-sent after last call', () => {
  const j = plan(base(), { sent: { 'dev1:main': '2026-12-02' } }, at('20:40'));
  assert.equal(j.length, 1);
  assert.equal(j[0].slot, 'last');
  assert.equal(plan(base(), { sent: { 'dev1:main': '2026-12-02', 'dev1:last': '2026-12-02' } }, at('20:50')).length, 0);
});

test('if the scheduler was down, only the latest due reminder is sent', () => {
  const j = plan(base(), {}, at('20:40')); // both 18:00 and 21:30 are due
  assert.deepEqual(j.map(x => x.slot), ['last']);
});

test('nothing more than 3 hours late; last call can be turned off', () => {
  const noLast = base({ settings: { ...base().settings, remindLast: '' } });
  assert.equal(plan(noLast, {}, at('20:05')).length, 0); // 21:05 local, 3h05 after 18:00
  assert.equal(plan(noLast, {}, at('19:55')).length, 1);
});

test('each device uses its own time zone', () => {
  const d = base({ push: { cph: sub('Europe/Copenhagen'), ny: sub('America/New_York') } });
  assert.deepEqual(plan(d, {}, at('17:05')).map(j => j.id), ['cph']);
  assert.deepEqual(plan(d, {}, at('23:05')).map(j => j.id), ['ny']); // 18:05 in New York
});

test('removed, expired and broken devices are skipped; bad time zone falls back to UTC', () => {
  assert.equal(plan(base({ deleted: { dev1: 5 } }), {}, at('17:05')).length, 0);
  assert.equal(plan(base(), { dead: { dev1: 'https://push.example/Europe/Copenhagen' } }, at('17:05')).length, 0);
  assert.equal(plan(base({ push: { a: { tz: 'UTC' } } }), {}, at('18:05')).length, 0);
  const bad = base({ push: { z: sub('Not/AZone') } });
  assert.equal(plan(bad, {}, at('18:05')).length, 1);
});

test('streak counts rest days like the app does', () => {
  // Mon 23 Nov – Tue 1 Dec 2026, one missed day (Thu 26) inside the week, today (Wed 2 Dec) not played yet
  const day = {};
  for (const d of ['2026-11-23', '2026-11-24', '2026-11-25', '2026-11-27', '2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01']) day[d] = 20;
  assert.equal(currentStreak(day, '2026-12-02', 5, 1), 8);
  assert.equal(currentStreak(day, '2026-12-02', 5, 0), 5); // no rest days: breaks at Thu 26
  delete day['2026-11-28'];                                 // second miss in the same week breaks it with 1 rest day
  assert.equal(currentStreak(day, '2026-12-02', 5, 1), 4);
});

test('messages mention the streak, or a neglected piece', () => {
  const sessions = [];
  for (let i = 1; i <= 6; i++) sessions.push({ date: `2026-11-${30 - i + 1}`.replace('-11-30', '-11-30'), minutes: 20, pieces: [] });
  sessions.push({ date: '2026-12-01', minutes: 20, pieces: [] });
  const withStreak = plan(base({ sessions }), {}, at('17:05'))[0].payload;
  assert.match(withStreak.title, /day streak/);
  const lonely = base({ sessions: [{ date: '2026-11-10', minutes: 20, pieces: ['Clair de lune'] }] });
  assert.match(plan(lonely, {}, at('17:05'))[0].payload.body, /Clair de lune/);
  assert.equal(lonelyPiece({ ...lonely, pieces: [{ name: 'clair de lune', status: 'ready' }] }, '2026-12-02'), null);
  const last = plan(base({ sessions }), { sent: { 'dev1:main': '2026-12-02' } }, at('20:40'))[0].payload;
  assert.match(last.title, /ends at midnight/);
});
