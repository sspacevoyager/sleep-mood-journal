# Sleep Calculator

[![CI](https://github.com/sspacevoyager/sleep-calculator/actions/workflows/ci.yml/badge.svg)](https://github.com/sspacevoyager/sleep-calculator/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

A self-hosted sleep calculator and sleep & mood diary. It works out bedtimes and alarm times from sleep cycles, keeps a daily log of sleep and mood, and shows how the two change over time. All data stays on your own server, in a single SQLite file.

| Calculator | Diary | Insights | Habits |
| --- | --- | --- | --- |
| ![Calculator](docs/screenshots/calculator.png) | ![Diary](docs/screenshots/diary.png) | ![Insights](docs/screenshots/insights.png) | ![Habits](docs/screenshots/habits.png) |

## Features

- **Sleep calculator**: bedtimes for a wake-up time, alarm times for "sleep now", and nap timings. Recommendations depend on age group and a configurable cycle length. Each option comes with a timed evening plan (caffeine cutoff, wind-down, screens off, morning light).
- **Diary**: bed and wake times, sleep latency, time awake in the night, sleep quality, mood on a −3 to +3 scale, energy, anxiety, irritability, caffeine, alcohol, exercise, naps, tags and notes.
- **Insights**:
  - mood over time (daily bars with a 7-day trend, or weekly averages with each week's range) from 2 weeks to 6 months
  - mood distribution and a mood-variability score
  - symptom trends, sleep duration, sleep debt with a recovery plan
  - schedule regularity
  - how habits and tags relate to sleep and mood
- **Quick check-ins**: log mood (and optionally energy, anxiety, irritability and a note) in two taps, as often as you like. Charts show each day's range.
- **Year at a glance**: a 12-month calendar of daily mood or sleep, modelled on the life chart used in mood care.
- **Daily rhythm**: tracks five daily anchors (getting up, first contact, start of activity, dinner, bedtime) and scores their regularity, after the Social Rhythm Metric.
- **Pattern alerts** (opt-in):
  - compares recent days with your own 4-week baseline
  - flags sleeping well below your usual while feeling energetic, sleep shrinking night after night, mood rising or falling for several days, and long sleep with low mood
  - each alert appears next to your personal warning-signs plan
- **Appointment report**: a one-page 30- or 90-day summary to print or save as PDF.
- **Habits and reminders**: daily habits with streaks, and reminders relative to your schedule. Reminders arrive as push notifications (even when the app is closed) or as a recurring calendar (`.ics`) file.
- **Works offline**: the app opens without a connection, and changes are queued on the device and synced when you're back online.
- **Private**: single-password login, no third-party services apart from the browser's own push service, automatic daily database backups, and JSON export and restore.

> This is a self-tracking tool, not a medical device. Alerts are prompts to pay attention, not a diagnosis.

## Quick start (Docker)

```bash
git clone https://github.com/sspacevoyager/sleep-calculator.git
```

```bash
cd sleep-calculator && cp .env.example .env
```

Set `APP_PASSWORD` in `.env` (at least 8 characters), then start it:

```bash
docker compose up -d --build
```

The app listens on `127.0.0.1:8080`. Put a reverse proxy with HTTPS in front of it (see below). The database is kept in the `sleep-data` Docker volume.

## Running without Docker

Requires Node.js 22.13 or newer.

```bash
npm ci && npm run build
```

```bash
echo 'APP_PASSWORD=your-long-password' > .env
```

```bash
PORT=8080 npm start
```

Data is written to `./data/sleep.db`. Set `DATA_DIR` to store it elsewhere.

## Reverse proxy and HTTPS

HTTPS is needed for secure login cookies, notifications and installing the app on a phone.

**Caddy** obtains certificates automatically:

```
sleep.example.com {
    reverse_proxy 127.0.0.1:8080
}
```

**nginx**, with a certificate from certbot (`sudo certbot --nginx -d sleep.example.com`):

```nginx
server {
    listen 80;
    server_name sleep.example.com;
    client_max_body_size 6m;
    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

## Configuration

| Variable | Default | Description |
| --- | --- | --- |
| `APP_PASSWORD` | (required) | Login password, at least 8 characters. |
| `PORT` | `8787` (`8080` in Docker) | HTTP port. |
| `DATA_DIR` | `./data` (`/data` in Docker) | Directory for `sleep.db`. |
| `TRUST_PROXY` | (unset) (`1` in Compose) | Set to `1` behind a reverse proxy, so client IPs and HTTPS are detected correctly. Forwarded headers are then only trusted from loopback and private-network addresses. |
| `COOKIE_SECURE` | auto | `1` or `0` to force the `Secure` cookie flag. Auto means secure when served over HTTPS. |
| `VAPID_SUBJECT` | project URL | Contact that push services may use, e.g. `mailto:you@example.com`. |
| `BACKUPS` | `1` | `0` turns off the daily database snapshots. |
| `BACKUP_KEEP` | `14` | Number of daily snapshots to keep. |
| `BACKUP_DIR` | `$DATA_DIR/backups` | Where snapshots are written. |

## Operations

| Task | Command |
| --- | --- |
| Update | `git pull && docker compose up -d --build` |
| Change password | Edit `.env`, then `docker compose up -d`. This signs out every device. |
| Logs | `docker compose logs -f` |
| Backups | Automatic: one snapshot a day in `/data/backups`, the last 14 kept. Download them from Settings → Automatic backups. |
| Copy backups off the server | `docker compose cp sleep:/data/backups ./sleep-backups` (e.g. from a nightly cron job) |
| Restore a snapshot | `docker compose stop`, then `docker compose cp ./sleep-YYYY-MM-DD.db sleep:/data/sleep.db`, then `docker compose start` |
| Export / import | Settings → Export (JSON), restorable from the same screen |

## Security

- **Login and sessions:** one password, hashed with scrypt. Sessions are stored hashed, last 180 days, and use `HttpOnly`, `SameSite` and `Secure` cookies.
- **Brute-force protection:** per-client and global limits on failed logins.
- **Request protection:** CSRF header checks, a strict Content-Security-Policy, HSTS over HTTPS, and no caching of API responses.

The data is not encrypted on disk, so protect the server and your backup files. See [SECURITY.md](SECURITY.md) for the full model and how to report a vulnerability.

## Push notifications

1. Open the app on your phone from your HTTPS address.
2. On iPhone or iPad (iOS 16.4 or later), add it to the Home Screen first and open it from there.
3. Go to **Habits → Deliver reminders → Enable on this device**.

The server keeps its own push keys (created on first start) and sends each reminder in your device's time zone. Use **Send test** to check delivery.

## Development

```bash
npm install
```

```bash
cp .env.example .env
```

Run these two in separate terminals:

```bash
npm run dev:server
```

```bash
npm run dev
```

The second command serves the app on http://localhost:5173 with hot reload and proxies `/api` to the API on port 8787. Run the tests with:

```bash
npm test
```

The tests cover:
- the sleep, alert and rhythm logic
- push scheduling across time zones
- the offline queue
- the HTTP API: auth, sessions, rate limiting, security headers, validation, check-ins, push subscriptions, backups and import/export

### Project structure

```
client/            React app (Vite)
  src/lib/         sleep, time and calendar logic (framework-free, unit tested)
  src/pages/       Calculator, Diary, Insights, Habits, Settings
server/            Express API and SQLite (node:sqlite)
test/              node:test suites
```

### Stack

React 19, React Router, Recharts and Vite on the frontend. Node.js, Express 5 and SQLite through the built-in `node:sqlite` module (no native dependencies) on the backend.

### API

All endpoints except login and health require a session cookie. Requests that change data also require the `X-Requested-With: sleep-app` header.

| Method | Path | Description |
| --- | --- | --- |
| `POST` | `/api/login` | `{ password }` → sets the session cookie |
| `POST` | `/api/logout` | Ends the session |
| `POST` | `/api/logout-others` | Ends all other sessions |
| `GET` | `/api/state` | Entries, habit log, settings, schedule, habits, reminders |
| `PUT` / `DELETE` | `/api/entries/:date` | Save or delete the diary entry for `YYYY-MM-DD` |
| `PUT` | `/api/habit-log/:date` | `{ habits: [...] }` |
| `PUT` | `/api/kv/:key` | `settings`, `plan`, `habits` or `reminders` |
| `PUT` / `DELETE` | `/api/checkins/:id` | Save or delete a quick check-in (id chosen by the client) |
| `GET` | `/api/push` | Public push key and number of subscribed devices |
| `POST` | `/api/push/subscribe`, `/api/push/unsubscribe`, `/api/push/test` | Manage push on a device, send a test |
| `GET` / `POST` | `/api/backups` | List snapshots / create one now |
| `GET` | `/api/backups/:name` | Download a snapshot |
| `GET` | `/api/export` | Full backup as JSON |
| `POST` | `/api/import` | Replace all data from a backup |
| `GET` | `/api/health` | Health check |

## License

[MIT](LICENSE)
