# Keystreak

A piano practice tracker for phone and tablet: streaks with rest days, a practice timer, a calendar, stats and charts, month and year summaries, and achievements.

It's a plain web app (one `index.html`, no build step) that installs to the home screen and works offline.

## Use it

Open the GitHub Pages site, then:

- **iPhone / iPad:** Safari → Share → *Add to Home Screen*
- **Android:** Chrome → ⋮ → *Install app*

## Sync between devices

Your data lives in `data.json` in a **private** repository on your account (default `keystreak-data`), so only you can see it.

1. Create a private repository named `keystreak-data`.
2. Create a **fine-grained** token with access to only that repository and **Contents: Read and write**.
3. Settings → *Sync between devices*: paste the token on each device and tap Connect.

Sessions merge by id (the newest edit wins), deletions sync as tombstones, settings use the most recent change, and two devices saving at once are merged and retried. Demo data never syncs. The token is kept in the browser's local storage on each device and is only sent to `api.github.com`.

Devices set up with the older gist sync keep working and show a *Move to a private repository* option that carries their data across.

## Features

- Streaks with rest days, daily goal ring, levels and achievements
- Practice timer with a built-in metronome (accents, tap tempo)
- Guided routines: timed blocks with a chime between them; tempo blocks drive the metronome
- Pieces: Learning → Polishing → Ready → Shelved, target tempo and tempo progress
- Calendar, stats, month/year summaries
- Daily reminders (web push from `reminders/` via GitHub Actions; needs the `DATA_TOKEN` secret, the same kind of fine-grained token as above, and `VAPID_PRIVATE_KEY`)
- Digital piano auto-logging over Web MIDI (Chrome/Edge on Android, Windows, Mac, ChromeOS; not Safari)

## Run locally

```
node serve.js
```

Then open http://localhost:5173.
