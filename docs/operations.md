# Operations

For a server without Docker, with the systemd services of `deploy`. They are the ones of the author's own server, so change the user, the folders and the address first. Commands run on the server, in `~/dormantwallet`, unless said otherwise.

| Service | Address |
|---|---|
| `dormantwallet-proxy` (Caddy, HTTPS) | Port 3450 |
| `dormantwallet-app` | 127.0.0.1:3050 |
| `dormantwallet-worker` | No port |
| PostgreSQL 16, its own cluster | 127.0.0.1:5434 |
| Redis | 127.0.0.1:6390 |

Settings and keys: `~/dormantwallet-data/app.env`, readable only by its owner. All variables are in `.env.example`.
User or password: `DW_PASSWORD=... npx tsx scripts/set-user.ts <user> ADMIN|VIEWER`. It closes that user's sessions.
Run all workers in one process, as the service does: the pace of each source is kept per process.

## Every day
Settings, **Queues and health** (administrators only) shows the worker process, the queues, the database and the last backup.

| Figure | Worry when |
|---|---|
| Worker process | It says "Stopped", or the JavaScript memory stays near its limit |
| Queues | One is paused and nobody paused it, or the same failure keeps coming back |
| Connections | They approach what the server allows |
| Last backup | Older than two days |

Settings, **Logs** keeps the last 500 warnings and errors of the workers, without keys. The whole log: `journalctl -u dormantwallet-worker -f`.
The same data is in `GET /api/health`, `GET /api/queues` and `GET /api/logs`, for administrators. To check from outside that the web answers: `curl -fsS -o /dev/null http://127.0.0.1:3050/login`.

## Backup
`deploy/backup.sh` runs daily from cron, checks that the copy can be read, notes its date for the health page and keeps the last 7 in `~/dormantwallet-data/backups`.
They are on the same disk as the database: take one elsewhere from time to time. `~/dormantwallet-data/app.env` is not in them and has to be kept apart.

## Restore
```
bash deploy/restore.sh ~/dormantwallet-data/backups/dormantwallet-YYYYMMDD-HHMM.dump --stop-services
```
1. It checks the file, and refuses if the services are running and `--stop-services` was not given.
2. It asks for the name of the database. Anything else cancels.
3. It copies the present data to `before-restore-*.dump`. The daily rotation does not delete that file: delete it yourself later.
4. It replaces everything in one transaction. If something fails, the database stays as it was and the services start again.
5. It applies the migrations newer than the copy and starts the services.

Scans continue from the checkpoints of the copy. The figures of the overview may be up to a minute old. To undo, restore the `before-restore` file.
If step 5 fails, the services stay stopped and the script says where the previous data is.

## Update
From the PC, with everything committed: `bash deploy/deploy-studio.sh`. It builds first, then stops the workers, applies the migrations and changes the folder; the previous version stays in `~/dormantwallet.old`.
Make a backup before an update with migrations. To go back: change the two folders, restart the services and, if a migration was applied, restore the backup.

## How movements are noticed
- **Networks read block by block** (see Settings, Networks): a wallet is checked when it appears in a new block. Delay: minutes.
- **The others**: the balance of dormant wallets with funds is read again in turns, the oldest check first, at most two batches per network and minute, and never the same wallet twice in an hour. The delay is one turn: dormant wallets / (2 × addresses per batch) minutes, longer when a source is paused or has used its quota. Scan Operations shows the hours since the oldest check.
- That second way notices a change of the **native balance**. If funds leave and the same amount returns between two checks, or only tokens move, it is not noticed.
- **Tokens** are compared when a wallet is analysed, not continuously. A wallet that receives a token it did not hold before raises no token alert, because the first reading does not say when it arrived. Tokens outside the list of the network are not read at all.
- A receipt never shows that the owner is back, and the alerts say so.

## Pace, memory and connections
Settings, Scanning frequency. Changes apply within half a minute, without a restart. The pace of each source is set apart, in Data sources: running a worker more often does not ask faster than that.
"Runs at the same time" is automatically one per network plus one. Each run of analysis uses several database connections, so with many networks lower it if the log says `Timed out fetching a new connection from the connection pool`, or raise `connection_limit` in `DATABASE_URL`.

## Retention
Nothing is deleted by default except expired sessions. Wallets, balances and blocks are never deleted. The daily cleaning is limited to 45 seconds and continues the next day.
PostgreSQL reuses the freed space, but the files do not shrink by themselves.

## Common problems
| What you see | What to do |
|---|---|
| "Workers stopped" | `sudo systemctl restart dormantwallet-worker`, then its log |
| A source is "Paused" | Nothing. It comes back after 30 seconds to 15 minutes |
| "Verify now" does nothing | See whether the Transaction analysis queue is paused |
| Nothing new and no errors | Scan Operations says why each worker is idle: address limit, queue full, no price yet |
| Failed jobs pile up | Read the last failure. Once solved, "Clear failed". Scheduled runs continue by themselves |
| The overview is slow | Queues and health, Biggest tables: an index may be missing |
| "unexpected origin" | Open the app at the exact address in `APP_ORIGIN` |
| `restore.sh` reports other connections | A `psql` or another worker is open: `SELECT pid, application_name FROM pg_stat_activity` |
