# Cong khai 2121 (Docker Compose + HTTPS)

Netlify static hosting is not supported: the application requires a continuous Express process, SQLite and SSE. Do not upload this archive to Netlify Drop.

1. On a VPS with Docker Engine and Compose v2, extract the archive. Point a domain A/AAAA record to the VPS and allow inbound TCP 80/443. Do not expose port 2121.
2. Copy `.env.example` to `.env`. Set `PUBLIC_DOMAIN` to your real DNS hostname, `ADMIN_USERNAME` (>=6), a unique `ADMIN_PASSWORD` (>=12), and `SESSION_SECRET` (>=32; generate with `openssl rand -hex 48`). Keep Messenger sending disabled until verified. Enter API keys only on the server. Compose overrides APP_URL, PORT, HOST, NODE_ENV, TRUST_PROXY and storage paths.
3. Run `docker compose up -d --build`, `docker compose ps`, `docker compose logs --tail=100 app proxy`. Visit `https://YOUR_DOMAIN/health` and then `/`. Caddy obtains HTTPS automatically once DNS and ports work.
4. Existing data is not included in this deployment archive. Before migration make a consistent SQLite backup using `npm run backup` in the old installation. Before the first app startup, build the image (`docker compose build app`) and copy the backup into the volume using `docker compose run --rm --no-deps -v /absolute/path/to/backup.sqlite:/migration.sqlite:ro --entrypoint sh app -c 'test ! -s /app/data/2121.sqlite || exit 1; cp /migration.sqlite /app/data/2121.sqlite'`. If the target database already exists, do not overwrite it blindly; migrate separately after backing up both databases. Start app again. Never use `docker compose down -v` unless intentionally deleting all data.
5. Set the actual extension ID in SYNC_EXTENSION_IDS. Reload extension and approve only your HTTPS domain when pairing. Configure Meta webhook at `https://YOUR_DOMAIN/webhook` and check its signature and subscriptions. Keep sending disabled until explicitly approved.
6. Back up periodically: `docker compose exec app npm run backup`; export backups outside the VPS. Never expose .env, data, or backups publicly.

Local development still uses `npm ci`, `.env` and `npm start` on Node 24. The extension requests optional HTTPS permissions per selected origin, not automatically at installation.
