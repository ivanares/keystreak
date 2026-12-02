// Sends due Keystreak reminders. Runs every 15 min from .github/workflows/reminders.yml.
// Reads the synced data from the private gist (secret GIST_TOKEN, scope: gist) and sends Web Push
// (secret VAPID_PRIVATE_KEY). Remembers what it sent in a second file in the same gist.
//
// Logs from a public repo's Actions are public, so this prints counts only: no endpoints, names or messages.
//
// Local testing: LOCAL_DIR=<folder with keystreak-data.json> VAPID_PRIVATE_KEY=... node send.js

const fs = require('fs');
const path = require('path');
const webpush = require('web-push');
const { plan } = require('./logic');

const DATA = 'keystreak-data.json';
const STATE = 'keystreak-reminder-state.json';
const VAPID_PUBLIC = 'BIG6ixDea3hP4Hv_dhJlXYkgv9X2lF0eQaauV_6vH-faDKAgQcXM6-m9HcC8AU7dHyLnKSlEPn7th0ydKRldzHs';
const SUBJECT = 'https://ivanares.github.io/keystreak/';

function localStore(dir) {
  return {
    read: async name => { try { return JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')); } catch (e) { return null; } },
    write: async (name, obj) => fs.writeFileSync(path.join(dir, name), JSON.stringify(obj, null, 2)),
  };
}

function gistStore(token) {
  const gh = async (p, opt = {}) => {
    const r = await fetch('https://api.github.com' + p, { ...opt, headers: {
      Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'keystreak-reminders',
      ...(opt.body ? { 'Content-Type': 'application/json' } : {}) } });
    if (!r.ok) throw new Error(`GitHub API ${r.status} on ${p.split('?')[0].replace(/[0-9a-f]{20,}/, '<gist>')}`);
    return r.json();
  };
  let gist;
  const find = async () => {
    if (gist) return gist;
    for (let page = 1; page <= 10; page++) {
      const list = await gh(`/gists?per_page=100&page=${page}`);
      const hit = list.find(g => g.files && g.files[DATA]);
      if (hit) return (gist = await gh('/gists/' + hit.id));
      if (list.length < 100) break;
    }
    return null;
  };
  return {
    read: async name => {
      const g = await find(); const f = g && g.files[name];
      if (!f) return null;
      const text = f.truncated ? await (await fetch(f.raw_url)).text() : f.content;
      return JSON.parse(text);
    },
    // PATCH with only this file leaves the app's data file untouched.
    write: async (name, obj) => {
      const g = await find();
      await gh('/gists/' + g.id, { method: 'PATCH', body: JSON.stringify({ files: { [name]: { content: JSON.stringify(obj) } } }) });
    },
  };
}

async function main() {
  const { GIST_TOKEN, VAPID_PRIVATE_KEY, LOCAL_DIR } = process.env;
  if (!VAPID_PRIVATE_KEY || (!GIST_TOKEN && !LOCAL_DIR)) {
    console.log('Reminders are not configured yet (missing GIST_TOKEN or VAPID_PRIVATE_KEY secret). Nothing to do.');
    return;
  }
  webpush.setVapidDetails(SUBJECT, VAPID_PUBLIC, VAPID_PRIVATE_KEY);
  const store = LOCAL_DIR ? localStore(LOCAL_DIR) : gistStore(GIST_TOKEN);

  const data = await store.read(DATA);
  if (!data) { console.log('No Keystreak data found in your gists yet.'); return; }
  const state = (await store.read(STATE)) || {};
  state.sent = state.sent || {}; state.dead = state.dead || {};

  const jobs = plan(data, state, new Date());
  let sent = 0, expired = 0, failed = 0;
  for (const j of jobs) {
    try {
      await webpush.sendNotification({ endpoint: j.sub.endpoint, keys: j.sub.keys }, JSON.stringify(j.payload), { TTL: 4 * 3600, urgency: 'high' });
      state.sent[j.sk] = j.date; sent++;
    } catch (e) {
      if (e.statusCode === 404 || e.statusCode === 410) { state.dead[j.id] = j.sub.endpoint; expired++; }
      else { failed++; console.error(`Push failed with status ${e.statusCode || '?'}`); }
    }
  }
  // Forget devices that are no longer in the data.
  for (const k of Object.keys(state.sent)) if (!(data.push || {})[k.split(':')[0]]) delete state.sent[k];
  for (const k of Object.keys(state.dead)) if (!(data.push || {})[k]) delete state.dead[k];
  if (sent || expired) await store.write(STATE, state);

  console.log(`Devices: ${Object.keys(data.push || {}).length}, due: ${jobs.length}, sent: ${sent}, expired: ${expired}, failed: ${failed}`);
  if (failed) process.exitCode = 1;
}

main().catch(e => { console.error(e.message); process.exitCode = 1; });
