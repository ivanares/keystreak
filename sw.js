// Offline support: network-first for the page, cache-first for everything else.
const CACHE = 'keystreak-v34';
const SOUNDS = 'keystreak-sounds-1'; // the piano recordings: kept across app updates
const ASSETS = ['./', './index.html', './manifest.webmanifest', './icon.svg', './icon-192.png', './icon-512.png', './apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)));
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE && k !== SOUNDS).map(k => caches.delete(k)))));
  self.clients.claim();
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Never cache sync traffic; only handle our own files and fonts.
  // our own files, fonts, and the PDF viewer from cdnjs (so sheet music works offline); never GitHub API traffic
  if (url.origin !== location.origin && !url.hostname.endsWith('gstatic.com') && !url.hostname.endsWith('fonts.googleapis.com') && url.hostname !== 'cdnjs.cloudflare.com') return;
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req).then(res => {
        // keep an offline copy only of the real app page, never of an error page or another URL
        const p = new URL(req.url).pathname, isApp = p.endsWith('/') || p.endsWith('/index.html');
        if (res.ok && isApp) { const copy = res.clone(); caches.open(CACHE).then(c => c.put('./index.html', copy)); }
        return res;
      }).catch(() => caches.match('./index.html'))
    );
    return;
  }
  e.respondWith(
    caches.match(req).then(hit => hit || fetch(req).then(res => {
      if (res.ok || res.type === 'opaque') {
        const copy = res.clone();
        caches.open(url.pathname.includes('/sounds/') ? SOUNDS : CACHE).then(c => c.put(req, copy));
      }
      return res;
    }))
  );
});

// Daily reminders, sent by the GitHub Actions workflow in reminders/.
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { d = {body: e.data && e.data.text()}; }
  e.waitUntil(self.registration.showNotification(d.title || 'Time for the piano 🎹', {
    body: d.body || 'A few minutes today keeps your streak alive.',
    icon: 'icon-192.png',
    badge: 'icon-192.png',
    tag: d.tag || 'keystreak-reminder', // a newer reminder replaces an older one
    renotify: true,
    data: {url: './index.html'},
  }));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil((async () => {
    const all = await clients.matchAll({type: 'window', includeUncontrolled: true});
    const open = all.find(c => c.url.startsWith(self.registration.scope));
    if (open) return open.focus();
    return clients.openWindow(e.notification.data?.url || './');
  })());
});
