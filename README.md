# DORMANTWALLET

Private blockchain intelligence platform. It discovers public addresses, reads their balance, works out how long they
have been still, and watches them for movement. All figures come from public chains; nothing is simulated.

**Version 0.2.0**: all seven phases of the specification are built. Bitcoin, Ethereum, Litecoin, Dogecoin, Solana, BNB Chain, Polygon
and TRON have an adapter; each one is switched on or off in Settings. See also [scoring](docs/scoring.md),
[security intelligence](docs/intelligence.md), [Recovery Lab](docs/recovery.md) and [operations](docs/operations.md).

## Parts
| Part | Where |
|---|---|
| Web and REST API (Next.js) | `src/app`, `src/components` |
| Workers (BullMQ) | `src/worker` |
| Chain adapters, one per network family | `src/server/adapters` |
| Source clients: pace, daily quota, pauses, usage | `src/server/providers` |
| Rules: classes, score, money, addresses | `src/server/domain`, `docs/scoring.md` |
| Facts of each network: tokens, labels, sources | `src/networks` |
| Vulnerabilities, incidents, reports | `src/server/intelligence` |
| Recovery Lab, one offline HTML file | `src/recovery` |
| Schema and migrations | `prisma` |

## On studio
| Service | Address |
|---|---|
| `dormantwallet-proxy` (Caddy, HTTPS) | https://192.168.1.166:3450 |
| `dormantwallet-app` | 127.0.0.1:3050 |
| `dormantwallet-worker` | no port |
| `postgresql@16-dormantwallet` | 127.0.0.1:5434, its own cluster |
| `dormantwallet-redis` | 127.0.0.1:6390 |

Settings and keys: `~/dormantwallet-data/app.env` (readable only by its owner). Variables are explained in `.env.example`.

- Deploy: commit, then `bash deploy/deploy-studio.sh`.
- Tests: `npm test` (no network or database). `bash deploy/test-integration-studio.sh` runs everything against `dormantwallet_test`.
- User or password: `DW_PASSWORD=... npx tsx scripts/set-user.ts <user> ADMIN|VIEWER`. Closes that user's sessions.
- Logs: `journalctl -u dormantwallet-worker -f`.
- Migrations: change `prisma/schema.prisma`, add a folder in `prisma/migrations`; deploying applies it.
- Copy: `deploy/backup.sh`, daily from cron, last 7 in `~/dormantwallet-data/backups`.
- Restore: `bash deploy/restore.sh <file> --stop-services`, see `docs/operations.md`.

With Docker elsewhere: `docker compose up -d --build`. **That file has not been run yet**: studio has no Docker.

## How discovery works
1. The historical indexer reads one block of every 1,024 (Bitcoin), 2,048 (Litecoin), 4,096 (Dogecoin), 16,384 (Ethereum), 65,536 (BNB Chain, Polygon, TRON) or 262,144 slots (Solana) across the whole chain, then the midpoints, and so on. The index is spread over every year from the first hour.
2. The last year is skipped: whoever appears in it is active. On Bitcoin and Ethereum new blocks are read to notice known wallets. The other networks produce too many for free sources: their dormant wallets have the balance reread in turns.
3. Every address gets its balance. From the minimum up, its history is read, oldest sighting first.
4. A checkpoint is saved with each block, in the same transaction as its addresses.

## Sources
No key is needed. Each source's limits are shown in Settings. The slowest step is reading histories. Ethereum shares them between
Blast and Tenderly; your own archive endpoint (`ETH_RPC_URL` with `ETH_RPC_IS_ARCHIVE=1`) is used first. Findings come from NVD, GitHub
advisories, bitcoincore.org and Electrum, and data breaches from Have I Been Pwned (CC BY 4.0).

Dogecoin is off by default: its source, dogechain.com, has [terms](https://dogechain.com/terms) that you have to accept first.

Run all workers in one process, as the service does: the request pace is kept per process. `WORKERS=` can pick a subset.

## If something fails
| What you see | What to do |
|---|---|
| A source is "Paused" | Nothing. It comes back after 30 seconds to 15 minutes |
| "Workers stopped" | `sudo systemctl restart dormantwallet-worker`, then its log |
| A scan is "Failed" | 25 errors on the way. Hover the error count to see the last one, then Resume |
| "Waiting for balances" or "for the analysis queue" | Normal: automatic scans wait while 50,000 addresses lack a balance or 3,000 wallets lack their history |
| "unexpected origin" | Open the app at the exact address in `APP_ORIGIN` |

## Limits that will not be lifted
The system does not test keys, look for weak signatures or generators in particular addresses, guess passwords, or collect leaked
credentials. It does not say that an old wallet is vulnerable or abandoned.
