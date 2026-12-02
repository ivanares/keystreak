// Sends due Keystreak reminders. Runs every 15 min from .github/workflows/reminders.yml.
//
// Reads the synced data from your PRIVATE data repo (secret DATA_TOKEN: a fine-grained token with
// "Contents: Read and write" on that repo only; repo name from DATA_REPO, default <owner>/keystreak-data)
// and sends Web Push (secret VAPID_PRIVATE_KEY). Remembers what it sent in reminder-state.json there.
// Older setups that still sync through a gist keep working with the GIST_TOKEN secret.
//
// Logs from a public repo's Actions are public, so this prints counts only: no endpoints, names or messages.
//
// Local testing: LOCAL_DIR=<folder with data.json> VAPID_PRIVATE_KEY=... node send.js
//                GITHUB_API=<url of a fake API> points the repo/gist stores elsewhere.

const fs = require('fs');
const path = require('path');
const webpush = require('web-push');
const { plan } = require('./logic');

const VAPID_PUBLIC = 'BIG6ixDea3hP4Hv_dhJlXYkgv9X2lF0eQaauV_6vH-faDKAgQcXM6-m9HcC8AU7dHyLnKSlEPn7th0ydKRldzHs';
const SUBJECT = 'https://ivanares.github.io/keystreak/';
const API = process.env.GITHUB_API || 'https://api.github.com';

function api(token) {
  return async (p, opt = {}) => {
    const r = await fetch(API + p, { ...opt, headers: {
      Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'keystreak-reminders',
      'X-GitHub-Api-Version': '2022-11-28', ...(opt.body ? { 'Content-Type': 'application/json' } : {}) } });
    if (r.status === 404) return null;
    if (!r.ok) throw Object.assign(new Error(`GitHub API ${r.status} on ${p.split('?')[0].replace(/[0-9a-f]{20,}/g, '<id>')}`), { status: r.status });
    return r.json();
  };
}

function localStore(dir) {
  const file = n => path.join(dir, n);
  return {
    readData: async () => { try { return JSON.parse(fs.readFileSync(file('data.json'), 'utf8')); } catch (e) { return null; } },
    readState: async () => { try { return JSON.parse(fs.readFileSync(file('reminder-state.json'), 'utf8')); } catch (e) { return null; } },
    writeState: async obj => fs.writeFileSync(file('reminder-state.json'), JSON.stringify(obj, null, 2)),
  };
}

function repoStore(token, repo) {
  const gh = api(token), b64 = s => Buffer.from(s, 'utf8').toString('base64');
  const read = async name => {
    const j = await gh(`/repos/${repo}/contents/${name}`);
    if (!j) return { obj: null, sha: null };
    const content = j.encoding === 'base64' && j.content ? j.content : (await gh(`/repos/${repo}/git/blobs/${j.sha}`)).content; // files over 1 MB
    return { obj: JSON.parse(Buffer.from(content, 'base64').toString('utf8')), sha: j.sha };
  };
  let stateSha = null;
  return {
    readData: async () => (await read('data.json')).obj,
    readState: async () => { const r = await read('reminder-state.json'); stateSha = r.sha; return r.obj; },
    writeState: async obj => {
      const body = { message: 'Reminder bookkeeping', content: b64(JSON.stringify(obj)) };
      if (stateSha) body.sha = stateSha;
      const r = await gh(`/repos/${repo}/contents/reminder-state.json`, { method: 'PUT', body: JSON.stringify(body) });
      stateSha = r && r.content && r.content.sha;
    },
  };
}

function gistStore(token) { // older setups: data in a secret gist
  const gh = api(token), DATA = 'keystreak-data.json', STATE = 'keystreak-reminder-state.json';
  let gist;
  const find = async () => {
    if (gist) return gist;
    for (let page = 1; page <= 10; page++) {
      const list = (await gh(`/gists?per_page=100&page=${page}`)) || [];
      const hit = list.find(g => g.files && g.files[DATA]);
      if (hit) return (gist = await gh('/gists/' + hit.id));
      if (list.length < 100) break;
    }
    return null;
  };
  const read = async name => {
    const g = await find(), f = g && g.files[name];
    if (!f) return null;
    return JSON.parse(f.truncated ? await (await fetch(f.raw_url)).text() : f.content);
  };
  return {
    readData: () => read(DATA),
    readState: () => read(STATE),
    writeState: async obj => { const g = await find(); await gh('/gists/' + g.id, { method: 'PATCH', body: JSON.stringify({ files: { [STATE]: { content: JSON.stringify(obj) } } }) }); },
  };
}

async function main() {
  const { DATA_TOKEN, GIST_TOKEN, VAPID_PRIVATE_KEY, LOCAL_DIR } = process.env;
  const repo = process.env.DATA_REPO || `${process.env.GITHUB_REPOSITORY_OWNER || 'ivanares'}/keystreak-data`;
  if (!VAPID_PRIVATE_KEY || (!DATA_TOKEN && !GIST_TOKEN && !LOCAL_DIR)) {
    console.log('Reminders are not configured yet (missing DATA_TOKEN or VAPID_PRIVATE_KEY secret). Nothing to do.');
    return;
  }
  webpush.setVapidDetails(SUBJECT, VAPID_PUBLIC, VAPID_PRIVATE_KEY);
  const store = LOCAL_DIR ? localStore(LOCAL_DIR) : DATA_TOKEN ? repoStore(DATA_TOKEN, repo) : gistStore(GIST_TOKEN);
  const source = LOCAL_DIR ? 'local folder' : DATA_TOKEN ? 'private repo' : 'gist (older setup)';

  const data = await store.readData();
  if (!data) { console.log(`No Keystreak data found yet (${source}).`); return; }
  const state = (await store.readState()) || {};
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
  if (sent || expired) await store.writeState(state);

  console.log(`Source: ${source}. Devices: ${Object.keys(data.push || {}).length}, due: ${jobs.length}, sent: ${sent}, expired: ${expired}, failed: ${failed}`);
  if (failed) process.exitCode = 1;
}

main().catch(e => { console.error(e.message); process.exitCode = 1; });
