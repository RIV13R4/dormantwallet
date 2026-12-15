# Security intelligence

A library of published weaknesses and documented incidents, with a review by a person and reports. Code in `src/server/intelligence`.

## What it never does
- It does not say that a wallet is vulnerable, and it does not suggest it from its age, years of use, balance or class.
- It does not test keys, look for weak signatures or random generators in particular addresses, or say which program created an address.
- It does not read, store or link leaked data, and it does not compare addresses with any leak.

## Sources
| Source | What is read | Every |
|---|---|---|
| bitcoincore.org | The official page of security advisories: title, date and extract | 6 h |
| Electrum | Advisories of its official GitHub repository | 6 h |
| GitHub Advisory Database (CC BY 4.0) | Reviewed advisories of the packages in `PACKAGES` | 6 h |
| NVD | The searches in `NVD_TERMS`, one request each | 6 h |
| Have I Been Pwned (CC BY 4.0) | The public list of breaches. Never the account or password searches | 12 h |

One run of the first four takes about 20 requests and two or three minutes. Pace, quota and pauses are in Settings, like any other source.
The CVE list of MITRE is not read apart: NVD publishes the same identifiers and texts.

Considered and left out: **DefiLlama hacks**. Read on 15 December 2026: its records carry no link to a source, and its terms forbid copying and republishing
the data without permission. An incident found there can be added by hand with its original source.

## What is kept (`parse.ts`)
- **NVD**: only if the description names wallet software (`SOFTWARE`) and is not about something else (`UNRELATED`: smart contracts, website plugins, hijacked packages, demo scripts). To widen or narrow the library, change those two lists.
- **GitHub**: only listed packages, never withdrawn advisories.
- **Have I Been Pwned**: verified breaches whose first sentence says that the organisation is a cryptocurrency one. The links inside the text are dropped.

Text, dates, severity and links are stored as published. Exceptions:
- Example code of GitHub advisories, and any value of 64 or more hexadecimal digits in them, is left out and marked as such. Some demonstrations print private keys.
- NVD has no titles, so the first sentence of the description is used.
- The subject ("Randomness", "Backup"...) is ours, by the words of the text.
- Severity carries the CVSS version. With several scores: 3.1, then 3.0, 4.0 and 2.0. At GitHub, the one that matches the published word.
- Affected and fixed versions come only from structured data. Otherwise "Not stated by the source".

## One record per finding
The identifier is the CVE, else the GHSA, else the address of the advisory. When several sources publish the same one, the project's own leads, then GitHub, then NVD; what the first lacks comes from the next and every link is kept. A score or versions taken from another source carry its name, for example "High 7.5 (NVD)".

Updating writes only what changed at the source. It never touches status, notes, confidence or subject, nor records written by hand. If a source does not answer, what it contributed before stays. When two records turn out to be the same finding they are joined: links to wallets and notes are kept, and the audit log records it.

## Review
Status, confidence and notes can be set on any record. The content can be edited only in records added by hand, which need a public https address. "Not relevant" hides a record and prevents linking it. Writing is for administrators and goes to the audit log.
Texts with the shape of a private key or a recovery phrase (12 words in a row of the standard list) are refused, and the refusal does not store them.

## Evidence of a wallet
Wallet profile, Security Findings. An administrator links a record only with an https address, a statement of at least 40 characters about what it shows of **that** wallet, and a confirmation. The result is "No evidence recorded" or a number of records. There is no risk score. Removing a link leaves a full copy in the audit log.

## Reports
- Library: `/intelligence/report`, with a period. Wallet: button "Report" in its profile.
- Print or save as PDF from the browser, or download Markdown or JSON (`/api/reports/library`, `/api/reports/wallet/<id>`, `?format=md|json`). The three come from the same structure.

## Limits
- NVD is searched by words. A record that uses others is not found.
- A record that a source withdraws or stops returning stays as it was last read. Mark it as not relevant.
- At most the newest 100 advisories of each GitHub request are read. When the limit is reached, the table of sources says so (in December 2026 the largest had fewer than 40).
- The Bitcoin Core page is HTML. If its layout changes, the reading fails with a visible message instead of returning nothing.
- Incidents that are not data breaches have no automatic source.
