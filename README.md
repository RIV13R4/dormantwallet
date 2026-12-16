<div align="center">

# DormantWallet

**Dormant wallet analyzer and wallet tracer for public blockchains**

Find the wallets that nobody has touched for years, understand each one, and follow the money back to where it came from.

[![CI](https://github.com/RIV13R4/dormantwallet/actions/workflows/ci.yml/badge.svg)](https://github.com/RIV13R4/dormantwallet/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-6a9c00.svg)](LICENSE)
![Self-hosted](https://img.shields.io/badge/self--hosted-yes-6a9c00.svg)
![No API keys](https://img.shields.io/badge/API%20keys-not%20needed-6a9c00.svg)

[Español](README.es.md) · [Install](#install) · [Wallet Tracer](#wallet-tracer) · [ECDSA Analysis](#ecdsa-signature-analysis) · [How it works](#how-it-works) · [Limits](#limits-that-will-not-be-lifted)

<img src="docs/images/overview.png" alt="Overview page with the number of wallets, their value and the years in which they were last used" width="900">

</div>

## What it does

DormantWallet builds its own index of public addresses, reads their balance, works out how long they have been still, and watches them in case they move. Every figure comes from a public blockchain. Nothing is simulated.

It is made for investigators, compliance teams, journalists and researchers who need to look at old or suspicious wallets and show where each statement comes from.

| Module | What you get |
|---|---|
| **Overview and Wallet Radar** | What has been indexed, by network, year and time without movement |
| **Wallet Database** | Every wallet with filters by value, age, class, score and last spend. CSV export |
| **Deep Dormant and Ancient Wallets** | Those that have been still for more than 5 and more than 10 years |
| **Wallet Tracer** | Who a wallet has dealt with, where its money came from, and what stands out |
| **ECDSA Signature Analysis** | Extract every signature from a wallet's transactions and check for nonce reuse, weak values and anomalies |
| **Reactivation Alerts** | A notice when a dormant wallet moves |
| **Vulnerability and Exposure Intelligence** | Published flaws of wallet software and documented incidents, each with its source |
| **Recovery Lab** | One offline page for the owner of an old backup: names the file, checks it, and says how to restore it |

## Wallet Tracer

Type an address and the tracer draws the wallets that paid it on the left and those that it paid on the right. Ask it to go back some steps and it opens the largest payers by itself, until it reaches newly mined coins, an exchange, a contract or a dead end.

<img src="docs/images/tracer.png" alt="Wallet Tracer: graph of connected wallets around an address" width="900">

Below the drawing, everything is written down to be read:

- **Where the money came from**: the share of the receipts that leads to each origin, with the path.
- **What was found**: direct transfers with addresses on the OFAC sanctions list, money that only passes through, bursts of payments to many addresses, transactions shaped like a CoinJoin, years of silence before a spend, and addresses that sign together.
- **Every counterparty and transfer that was read**, with names where a public source gives one, dates, amounts and a link to a public explorer. All of it goes to a CSV.
- **Your own title and notes** for each investigation.

<img src="docs/images/tracer-findings.png" alt="Origin of the money and list of findings of an investigation" width="900">

| Network | Traced | Source |
|---|---|---|
| Bitcoin | Yes | mempool.space and Blockstream |
| Litecoin | Yes | Litecoin Space |
| Ethereum | Yes, with a list of known tokens | Blockscout |
| TRON | Yes, with a list of known tokens | TronGrid |
| Solana | SOL only, a sample of long histories | Solana public RPC |
| Polygon, BNB Chain, Dogecoin | Not yet | No free source in use lists their transfers |

These are **leads, not proof**. How shares are worked out, what each observation means and what can be missing is in [docs/tracer.md](docs/tracer.md).

## ECDSA Signature Analysis

Type an address and the module fetches every outgoing transaction signed by it, extracts the raw ECDSA values (`r`, `s`) from each one, and runs a set of cryptographic checks in the background. A badge appears in the menu when the job is done.

<img src="docs/images/ecdsa.png" alt="ECDSA Signature Analysis: list of past analyses with their status" width="900">

The checks look for patterns that have led to private-key recovery in documented historical incidents:

| Severity | Check | What it means |
|---|---|---|
| **Critical** | Nonce reuse (same `r`, different `s`) | Two transactions used the same random number; the private key is derivable by arithmetic |
| **Critical** | Identical signature | Same `(r, s)` pair on different transaction hashes |
| **Critical** | Same nonce across inputs (Bitcoin) | Two inputs in one transaction share `r`; same consequence |
| **High** | Small `r` or small `s` (< 2¹²⁸) | The random number was drawn from a space far smaller than expected |
| **Medium** | High-s value (Bitcoin / Litecoin) | Signature was made before BIP62 enforcement; indicates old or non-standard software |
| **Medium** | Leading zeros in `r` | Statistical anomaly worth noting |
| **Low** | `r = s` | Very unusual coincidence |

<img src="docs/images/ecdsa-eth.png" alt="ECDSA analysis detail for an Ethereum address: 38 transactions, 38 signatures, no anomalies" width="900">

Results are **leads, not proof**. Repeating a pattern is a reason to investigate further, not evidence of a compromised key. Bitcoin and Litecoin signatures are read from witness data and scriptSig (mempool.space / litecoinspace.org). Ethereum values come from Blockscout and a public RPC node. Up to 1 000 transactions per address, with no API key needed.

<img src="docs/images/ecdsa-btc.png" alt="ECDSA analysis detail for a Bitcoin P2SH-P2WPKH address: 525 transactions, 502 signatures extracted" width="900">

## One wallet in detail

<img src="docs/images/wallet.png" alt="Page of one wallet with its balance, dates and dormancy score" width="900">

The dormancy score is explained part by part, and each wallet says how sure its dates are. See [docs/scoring.md](docs/scoring.md).

## Install

You need a computer with [Docker](https://docs.docker.com/get-docker/), about 4 GB of memory, and disk space for an index that grows every day.

```bash
git clone https://github.com/RIV13R4/dormantwallet.git
cd dormantwallet
docker compose up -d --build
```

Open **http://localhost:3050** in Chrome, Edge or Firefox.

### First sign in

| User | Password |
|---|---|
| `admin` | `Dormant#Explorer26` |

That password is public, so it is only for a first look. The application reminds you until you change it:

```bash
docker compose exec -e DW_PASSWORD='your own password' app npx tsx scripts/set-user.ts admin ADMIN
```

To start with your own password, set `ADMIN_PASSWORD` in a `.env` file before the first start. The same command with another name and `VIEWER` adds people who can look and trace, but not change settings.

The workers begin at once. The first wallets appear within minutes, and the index gets better over days: free sources are slow on purpose.

### Settings

All of them are optional and go in a `.env` file next to `docker-compose.yml`.

| Variable | Use |
|---|---|
| `ADMIN_PASSWORD` | Password of `admin` on a new installation |
| `APP_ORIGIN` | Exact address in the browser. Default: `http://localhost:3050` |
| `DB_PASSWORD`, `REDIS_PASSWORD` | Letters and numbers only. Set them before the first start if other people use the machine |
| `ETH_RPC_URL`, `ETH_RPC_IS_ARCHIVE` | Your own Ethereum node. Much faster than the free ones |
| `COINGECKO_API_KEY` | Your own key for prices |

Only your own computer can open the application. To offer it to others, put an HTTPS proxy in front, set `APP_ORIGIN` to its `https://` address, and change the default password first.

<details>
<summary><b>Install without Docker</b></summary>

You need Node.js 22, PostgreSQL 16 and Redis 7.

```bash
npm ci
cp .env.example .env            # write your database, Redis and address
set -a; . ./.env; set +a
npx prisma migrate deploy
npm run db:seed                 # networks, sources and the admin user
npm run build
npm start                       # web, port 3050
npm run worker                  # in another terminal, with the same variables
```

The database has to keep its dates in UTC: `ALTER ROLE your_user SET timezone = 'UTC'`. The `deploy` folder has systemd services and an HTTPS proxy as an example. Backups, updates and daily care are in [docs/operations.md](docs/operations.md).
</details>

<details>
<summary><b>If something fails</b></summary>

| What you see | What to do |
|---|---|
| A source is "Paused" | Nothing. It comes back after 30 seconds to 15 minutes |
| "Workers stopped" | `docker compose restart worker`, then `docker compose logs worker` |
| A scan is "Failed" | Hover the error count to see the last error, then press Resume |
| "Waiting for balances" or "for the analysis queue" | Normal: scans wait while too many addresses lack their balance or history |
| "unexpected origin" | Open the application at the exact address in `APP_ORIGIN` |
| A trail stops with an error | The free source is resting. Press Follow again later: what was read is kept |
</details>

## How it works

```mermaid
flowchart LR
  S[Free public sources] -->|paced requests| W[Workers]
  W --> D[(PostgreSQL)]
  D --> A[Web and REST API]
  A --> U[Your browser]
  A -->|jobs| Q[(Redis queue)]
  Q --> W
```

1. **Discovery.** A worker reads a sample of blocks across the whole life of each chain, and then fills in the gaps. The index covers every year from the first hours.
2. **Balance.** Each address gets its balance, valued in euros and dollars.
3. **History.** From a minimum value up, the history is read to date the first use, the last movement and the last spend.
4. **Score.** Time and activity give a class, from Active to Ancient, and a score from 0 to 100 with a confidence level.
5. **Watch.** Known wallets are checked again, and an alert is raised when a dormant one moves.

Bitcoin and Ethereum are indexed from the start. Litecoin, Solana, Polygon, TRON, BNB Chain and Dogecoin are switched on in Settings, under Networks. Before switching on Dogecoin, read the [terms](https://dogechain.com/terms) of its source. The tracer works on its five networks even when their indexing is off. Every source has its own pace and daily quota, which you can change. Please keep them gentle: they are free services.

| Part | Where |
|---|---|
| Web and REST API (Next.js, React) | `src/app`, `src/components` |
| Workers (BullMQ) | `src/worker` |
| Reading of each network | `src/server/adapters`, `src/server/chains`, `src/networks` |
| Wallet Tracer | `src/server/tracer`, `src/worker/trace.ts` |
| Pace, quota and pauses of the sources | `src/server/providers` |
| Database schema (Prisma) | `prisma` |
| Recovery Lab | `src/recovery` |

Tests: `npm test` needs no network and no database. GitHub runs them on every change, together with the database tests and a real installation with Docker.

## Privacy

It runs on your machine and has no telemetry. Public sources do see the addresses you look up and your internet address. The Recovery Lab page makes no connections at all.

## Limits that will not be lifted

- It does not test keys, look for weak keys in particular addresses, guess passwords or collect leaked credentials.
- It does not say that an old wallet is abandoned or vulnerable. Still does not mean ownerless.
- The tracer does not say who owns an address and gives no guilt or risk score. A pattern can have an ordinary explanation.
- Not appearing on the sanctions list clears nobody. The list is a community copy of the official one.

Nothing here is legal or financial advice. Check every lead with the original source before acting on it, and follow the law of your country on personal data.

## Contributing

Issues and pull requests are welcome, above all new free sources for the networks that cannot be traced yet. Please run `npm run typecheck` and `npm test` first.

## License

[MIT](LICENSE). Data from third parties keeps its own terms: see [security intelligence](docs/intelligence.md) and [the tracer](docs/tracer.md).
