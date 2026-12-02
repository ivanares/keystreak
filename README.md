# Keystreak

A piano practice tracker for phone and tablet: streaks with rest days, a practice timer, a calendar, stats and charts, month and year summaries, and achievements.

It's a plain web app (one `index.html`, no build step) that installs to the home screen and works offline.

## Use it

Open the GitHub Pages site, then:

- **iPhone / iPad:** Safari → Share → *Add to Home Screen*
- **Android:** Chrome → ⋮ → *Install app*

## Sync between devices

Settings → *Sync between devices*. Create a GitHub token with only the **gist** scope, paste it on each device, and tap Connect. Your data is stored in a private gist (`keystreak-data.json`) on your account. Sessions merge by id (the newest edit wins), deletions sync as tombstones, and settings use the most recent change.

The token is kept in the browser's local storage on each device and is only sent to `api.github.com`.

## Features

- Streaks with rest days, daily goal ring, levels and achievements
- Practice timer with a built-in metronome (accents, tap tempo)
- Guided routines: timed blocks with a chime between them; tempo blocks drive the metronome
- Pieces: Learning → Polishing → Ready → Shelved, target tempo and tempo progress
- Calendar, stats, month/year summaries
- Daily reminders (web push from `reminders/` via GitHub Actions; needs `GIST_TOKEN` and `VAPID_PRIVATE_KEY` secrets)
- Digital piano auto-logging over Web MIDI (Chrome/Edge on Android, Windows, Mac, ChromeOS; not Safari)

## Run locally

```
node serve.js
```

Then open http://localhost:5173.
