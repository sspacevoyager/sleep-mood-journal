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
- **Pattern alerts** (opt-in): highlights combinations such as several short nights with raised mood or energy, or long sleep with low mood, alongside a personal warning-signs plan.
- **Habits and reminders**: daily habits with streaks, and reminders relative to your schedule. Reminders are delivered as browser notifications or exported as a recurring calendar (`.ics`) file.
- **Installable**: a web app manifest and service worker let you add it to a phone's home screen.
- **Private**: single-password login, no third-party services, and JSON backup and restore.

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

## Operations

| Task | Command |
| --- | --- |
| Update | `git pull && docker compose up -d --build` |
| Change password | Edit `.env`, then `docker compose up -d`. This signs out every device. |
| Logs | `docker compose logs -f` |
| Backup (in the app) | Settings → Download backup (JSON, restorable from the same screen) |
| Backup (database file) | `docker compose stop && docker compose cp sleep:/data/sleep.db ./sleep-backup.db && docker compose start` |

## Security

- **Login and sessions:** one password, hashed with scrypt. Sessions are stored hashed, last 180 days, and use `HttpOnly`, `SameSite` and `Secure` cookies.
- **Brute-force protection:** per-client and global limits on failed logins.
- **Request protection:** CSRF header checks, a strict Content-Security-Policy, HSTS over HTTPS, and no caching of API responses.

The data is not encrypted on disk, so protect the server and your backup files. See [SECURITY.md](SECURITY.md) for the full model and how to report a vulnerability.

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

The tests cover the sleep and alert logic and the HTTP API, including auth, sessions, rate limiting, security headers, validation and import/export.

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
| `GET` | `/api/export` | Full backup as JSON |
| `POST` | `/api/import` | Replace all data from a backup |
| `GET` | `/api/health` | Health check |

## License

[MIT](LICENSE)
