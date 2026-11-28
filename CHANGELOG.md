# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/).

## [2.2.1] - 2026-11-28

### Security
- Push subscriptions must point to a public HTTPS push service. IP addresses, custom ports, and local or internal hostnames are refused.
- Daily backup snapshots no longer contain login sessions.
- When the server ends a device's session (*Log out other devices*, a password change or expiry), that device's offline copy of the diary is removed on its next connection.

### Fixed
- Removed unused code found by linting.

## [2.2.0] - 2026-11-28

### Added
- Push notifications for reminders, delivered by your server even when the app is closed (Web Push with per-installation VAPID keys, sent in your device's time zone).
- Quick mood check-ins from any page, any number of times a day. The mood chart shows each day's range.
- Year-at-a-glance calendar of daily mood or sleep.
- Automatic daily database snapshots with rotation, listed and downloadable in Settings.
- Alerts based on your personal 4-week baseline, including sleep dropping night after night and mood rising or falling over several days.
- Daily rhythm tracking with a regularity score, after the Social Rhythm Metric.
- Printable 30- or 90-day appointment report.
- Offline use: the app opens without a connection, and changes are queued and synced when it returns.

### Changed
- The JSON export format is now version 3 and includes check-ins. Older exports can still be imported.

## [2.1.0] - 2026-11-28

### Security
- Changing `APP_PASSWORD` signs out all sessions.
- New *Log out other devices* option in Settings.
- A global failed-login limit alongside the per-client limit. Password checks are non-blocking and capped.
- `X-Forwarded-*` headers are only trusted from loopback and private networks.
- Content-Security-Policy, HSTS over HTTPS, cross-origin headers, and `no-store` caching for the API.
- Added `SECURITY.md`.

### Fixed
- `HEAD` requests to app pages return 200.

## [2.0.0] - 2026-11-28

### Changed
- Rewritten as a React app with an Express API and a SQLite database, self-hosted with Docker or Node.js.
- New light theme with bottom tab navigation. Installable on phones.

### Added
- Single-password login with long-lived sessions.
- Mood over time: daily bars with a 7-day trend, or weekly averages with highs and lows, from 2 weeks to 6 months.
- Mood distribution, mood variability, and energy, anxiety and irritability trends.
- Import of backups from version 1.
- Tests for the sleep logic and the API, CI on Node 22 and 24, MIT license.

## [1.1.0] - 2026-11-27

### Added
- Sleep and mood diary: sleep timing and quality, mood from −3 to +3, energy, anxiety, irritability, habits, tags and notes.
- Insights: sleep and mood chart, sleep debt with a recovery plan, schedule regularity, habit effects, and opt-in pattern alerts.
- Habits with streaks. Reminders relative to your schedule, as notifications or a calendar (`.ics`) export.
- Nap mode, age-based sleep targets, configurable cycle length, and a timed evening plan.

### Fixed
- Bedtimes that have passed are marked as missed. Wake-up times show today or tomorrow, and "sleep now" stays up to date.

## [1.0.0] - 2026-11-27

### Added
- Single-page calculator for bedtimes and wake-up times based on 90-minute sleep cycles.

[2.2.1]: https://github.com/sspacevoyager/sleep-calculator/compare/v2.2.0...v2.2.1
[2.2.0]: https://github.com/sspacevoyager/sleep-calculator/compare/v2.1.0...v2.2.0
[2.1.0]: https://github.com/sspacevoyager/sleep-calculator/compare/v2.0.0...v2.1.0
[2.0.0]: https://github.com/sspacevoyager/sleep-calculator/compare/v1.1.0...v2.0.0
[1.1.0]: https://github.com/sspacevoyager/sleep-calculator/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/sspacevoyager/sleep-calculator/releases/tag/v1.0.0
