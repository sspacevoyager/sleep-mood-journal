# Sleep Calculator

A private, self-hosted sleep and mood app. It runs on your own server, and your data is stored in a SQLite database there. It's protected by a password, and you can install it on your phone's home screen.

- **Sleep calculator**: bedtimes for a wake-up time, alarm times if you sleep now, and power naps. Recommendations follow your age group and cycle length, and each option comes with a timed evening plan (caffeine cutoff, wind-down, screens off, morning light).
- **Sleep & mood diary**: bed and wake times, time to fall asleep, time awake in the night, sleep quality, mood (−3 to +3), energy, anxiety, irritability, caffeine, alcohol, exercise, naps, tags and notes.
- **Insights**:
  - mood-over-time charts (daily bars with a 7-day trend, or weekly averages with each week's high and low) over 2 weeks to 6 months
  - mood mix and mood-swing score
  - energy, anxiety and irritability trends
  - sleep chart and sleep debt with a recovery plan
  - regularity, and what affects your sleep
- **Pattern alerts** (opt-in): flags patterns such as short sleep with rising mood or energy, or long sleep with low mood. They're shown next to your own warning-signs plan.
- **Habits & reminders**: daily habits with streaks, reminders tied to your schedule, a calendar (.ics) export and app notifications.

> For general wellbeing, not medical advice.

---

## Run it on your server (Docker)

You need a Linux server with [Docker](https://docs.docker.com/engine/install/) and the Docker Compose plugin.

1. Download the code:

```bash
git clone https://github.com/sspacevoyager/sleep-calculator.git
```

```bash
cd sleep-calculator
```

2. Create your settings file and choose a password (at least 8 characters):

```bash
cp .env.example .env
```

```bash
nano .env
```

3. Start it:

```bash
docker compose up -d --build
```

The app is now running at `http://localhost:8080` on the server. By default it only listens on the server itself (127.0.0.1), so you put a web server with HTTPS in front of it. Step 4 sets that up.

### 4. Add a domain and HTTPS

Point a domain such as `sleep.example.com` at your server's IP address first.

**Option A: Caddy.** Caddy gets the HTTPS certificate automatically. Put this in `/etc/caddy/Caddyfile`:

```
sleep.example.com {
    reverse_proxy 127.0.0.1:8080
}
```

```bash
sudo systemctl reload caddy
```

**Option B: nginx with certbot.** Create `/etc/nginx/sites-available/sleep`:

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

```bash
sudo ln -s /etc/nginx/sites-available/sleep /etc/nginx/sites-enabled/ && sudo nginx -t && sudo systemctl reload nginx
```

```bash
sudo certbot --nginx -d sleep.example.com
```

Open `https://sleep.example.com`, log in, then add the app to your phone's home screen:

- **iPhone (Safari):** Share, then *Add to Home Screen*.
- **Android (Chrome):** ⋮, then *Add to Home screen* or *Install app*.

**No domain?** Change the port line in `docker-compose.yml` to `"8080:8080"`, set `TRUST_PROXY=` (empty) in `.env`, and open `http://YOUR-SERVER-IP:8080`. It works, but without HTTPS your password travels unencrypted and phone notifications won't work, so use this only on a home network.

---

## Everyday tasks

**Update to the latest version**

```bash
git pull && docker compose up -d --build
```

**Change your password:** edit `APP_PASSWORD` in `.env`, then run:

```bash
docker compose up -d
```

**Back up:** in the app, open **Settings → Download backup** (a JSON file you can restore from the same screen). To copy the raw database file instead:

```bash
docker compose stop && docker compose cp sleep:/data/sleep.db ./sleep-backup.db && docker compose start
```

**View logs**

```bash
docker compose logs -f
```

**Move from the old single-file version:** in the old version, use *Settings → Download backup*. In the new app, use *Settings → Restore from backup*. If you open the new app in the same browser at the same address, it also offers to import the old data automatically.

Your data lives in the Docker volume `sleep-data`. It survives updates, restarts and rebuilds. Only `docker compose down -v` deletes it.

---

## Development

Requires Node.js 22.13 or newer.

```bash
npm install
```

```bash
cp .env.example .env
```

Run these two in separate terminals: the API on port 8787, and the app on port 5173 with hot reload.

```bash
npm run dev:server
```

```bash
npm run dev
```

Open http://localhost:5173. For a production build without Docker:

```bash
npm run build && PORT=8080 npm start
```

### How it's built

| Part | Tech |
| --- | --- |
| App | React 19, React Router, Recharts, Vite. Installable as an app, with a service worker that caches the app shell (never your data) |
| API | Node.js + Express 5 (`server/index.js`) |
| Database | SQLite via Node's built-in `node:sqlite`, so there are no native modules to compile. The file is `/data/sleep.db` |
| Login | One password from `APP_PASSWORD`. Sessions last 180 days in an httpOnly cookie, failed attempts are rate-limited, and changes require an extra request header that blocks cross-site requests |
