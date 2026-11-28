# Security

## Reporting a vulnerability

Please report security issues privately through [GitHub's private vulnerability reporting](https://github.com/sspacevoyager/sleep-calculator/security/advisories/new) rather than in a public issue. Include steps to reproduce and the version or commit you tested. You can expect an initial reply within a week.

## Supported versions

Only the latest commit on `main` receives fixes.

## Security model

Sleep Calculator is a single-user, self-hosted app. One password protects one diary.

**Authentication and sessions**
- The password comes from `APP_PASSWORD` (minimum 8 characters). It's verified with scrypt using a per-installation salt and a constant-time comparison.
- Session tokens are 256-bit random values. Only their SHA-256 hash is stored, and they're sent in an `HttpOnly`, `SameSite=Lax` cookie, which is `Secure` over HTTPS. Sessions last 180 days.
- Changing `APP_PASSWORD` and restarting signs out every session. Settings → *Log out other devices* ends all sessions except the current one.

**Brute-force protection**
- Login locks for 15 minutes after 8 failed attempts from one client, or after 50 failed attempts from all clients combined.
- At most 4 password checks run at once.
- Existing sessions keep working during a lockout.

**Requests**
- Every request that changes data must carry the `X-Requested-With: sleep-app` header, in addition to the `SameSite` cookie (CSRF protection).
- All input is validated server-side, and all SQL uses parameterized statements.

**Response headers**
- A strict Content-Security-Policy (`script-src 'self'`, `frame-ancestors 'none'`), `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Cross-Origin-Opener-Policy`, `Cross-Origin-Resource-Policy` and `Permissions-Policy`.
- HSTS over HTTPS.
- `Cache-Control: no-store` on all API responses.

**Proxy headers**
- With `TRUST_PROXY=1`, `X-Forwarded-*` headers are only honoured from loopback and private-network addresses. Clients connecting directly can't spoof their IP or protocol.

**Container**
- The app runs as a non-root user and is published only on `127.0.0.1` by default.

**Data on your devices and push**
- **Offline copy:** for offline use, the app keeps a copy of your data, and any changes not yet synced, in the browser's local storage on each device you log in from. Logging out removes both. If the server ends a device's session (*Log out other devices*, a password change or expiry), the copy is removed the next time that device connects; unsynced changes stay queued until you log in again.
- **Push services:** the browser's push service (Apple, Google or Mozilla) only receives encrypted notifications with the reminder's title and text, never diary data. Push keys are created per installation and stored in the database.
- **Push endpoints:** the server only sends notifications to public HTTPS push-service addresses, never to IP addresses or local or internal hostnames.
- **Backups:** daily snapshots are written with owner-only file permissions and exclude login sessions. They do contain the password hash and push keys, so a restored backup keeps working; treat backup files as private.

## What this does not protect against

- **Server access.** The database (`sleep.db`), its daily snapshots and exported files are not encrypted. Anyone with access to the server, the Docker volume or a backup file can read the diary. Keep the server patched, restrict who can log in to it, and store backups privately.
- **Plain HTTP.** Without HTTPS, the password and session cookie travel unencrypted. Always serve the app through HTTPS when it's reachable beyond your own machine.
- **Weak passwords.** Rate limiting slows guessing but doesn't replace a long, unique password. There is no two-factor authentication.
- **A shared or lost device.** The on-device copy stays until you log out. On a shared computer, always log out. For a lost phone, use *Log out other devices*; the copy stays readable on that phone until it next connects to the server.
- **Lockout by an attacker.** Someone flooding the login with wrong passwords can keep it locked. Devices that are already signed in are not affected.
