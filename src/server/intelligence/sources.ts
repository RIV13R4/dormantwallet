import type { SourceInfo } from "@/networks/types";

/** Request pace and quota of each service. Plain facts: safe to import from src/networks, which the browser also loads. */
export const INTELLIGENCE_PROVIDERS: SourceInfo[] = [
  { key: "nvd", name: "NVD (NIST)", purpose: "Published CVE records about wallet software", minIntervalMs: 8_000, dailyQuota: 400,
    limitations: "Read without a key, at a slow pace. Searches by the words of the description, so a record worded differently is missed." },
  { key: "github-advisories", name: "GitHub advisories", purpose: "Reviewed advisories of wallet and signature packages, and those of the Electrum project", minIntervalMs: 3_000, dailyQuota: 200,
    limitations: "60 requests an hour without a key, shared by everything on this internet address." },
  { key: "bitcoincore-site", name: "bitcoincore.org", purpose: "Official Bitcoin Core security advisories", minIntervalMs: 10_000, dailyQuota: 24,
    limitations: "One web page with a short extract of each advisory. If its layout changes, reading stops and says so." },
  { key: "hibp", name: "Have I Been Pwned", purpose: "Public catalogue of data breaches, metadata only", minIntervalMs: 10_000, dailyQuota: 12,
    limitations: "Only the public list of breaches is read. Account and password searches are never used." },
];

export type CatalogueSource = { key: string; name: string; url: string; note: string };
/** Where a record comes from, as cited in pages and reports. */
export const CATALOGUE: CatalogueSource[] = [
  { key: "bitcoin-core", name: "Bitcoin Core security advisories", url: "https://bitcoincore.org/en/security-advisories/", note: "Official list of the project: title, date and extract. The full text is at each link." },
  { key: "electrum", name: "Electrum security advisories", url: "https://github.com/spesmilo/electrum/security/advisories", note: "Published by the project in its official repository." },
  { key: "github-advisories", name: "GitHub Advisory Database", url: "https://github.com/advisories", note: "Reviewed advisories of a fixed list of wallet, key and signature packages. Licence: CC BY 4.0." },
  { key: "nvd", name: "National Vulnerability Database", url: "https://nvd.nist.gov", note: "CVE records found by fixed search terms and kept only if they name wallet software. This product is not endorsed or certified by the NVD." },
  { key: "hibp", name: "Have I Been Pwned", url: "https://haveibeenpwned.com", note: "Metadata of breaches at cryptocurrency companies and services. Licence: CC BY 4.0. Leaked data is never read." },
  { key: "manual", name: "Entered by an administrator", url: "", note: "Written by hand, always with a public source." },
];
export const catalogue = (key: string | undefined) => CATALOGUE.find((s) => s.key === key);

export const VULNERABILITY_SOURCES = ["bitcoin-core", "electrum", "github-advisories", "nvd"] as const;
export const VULN_CATEGORIES = { LIBRARY: "Library", WALLET_SOFTWARE: "Wallet software", RANDOMNESS: "Randomness", BACKUP: "Backup", NODE: "Node", HARDWARE: "Hardware wallet", OTHER: "Other" } as const;
export const INCIDENT_CATEGORIES = { BACKUP_EXPOSURE: "Backup exposure", DATABASE_LEAK: "Database leak", INSECURE_STORAGE: "Insecure storage", CUSTODY: "Custody", WALLET_SOFTWARE: "Wallet software", CLOUD_MISCONFIGURATION: "Cloud misconfiguration", OTHER: "Other" } as const;
export const STATUSES = { UNREVIEWED: "Not reviewed", IN_REVIEW: "In review", CONFIRMED: "Confirmed", NOT_RELEVANT: "Not relevant" } as const;
export const NOT_STATED = "Not stated by the source";

/** Words searched in NVD, one request each. Every answer then has to pass the rules in parse.ts. */
export const NVD_TERMS = ["bitcoin core", "bitcoin wallet", "ethereum wallet", "crypto wallet", "hardware wallet", "electrum", "trezor", "ledger nano", "metamask", "trust wallet", "libbitcoin", "bitcoinjs", "secp256k1", "go-ethereum"];

/** Packages that create keys, sign, or keep wallets. A name that does not exist simply returns nothing. */
export const PACKAGES: { category: keyof typeof VULN_CATEGORIES; names: string[] }[] = [
  { category: "LIBRARY", names: ["elliptic", "secp256k1", "tiny-secp256k1", "@noble/curves", "@noble/secp256k1", "bitcoinjs-lib", "bip32", "bip38", "bip39", "ecpair", "bitcore-lib", "ethers", "web3", "ethereumjs-util", "ethereumjs-wallet", "@solana/web3.js", "xrpl", "tronweb",
    "ecdsa", "eth-account", "coincurve", "bitcoinlib", "mnemonic", "org.bitcoinj:bitcoinj-core", "org.web3j:core", "bitcoin", "k256", "libsecp256k1", "tiny-bip39", "github.com/btcsuite/btcd/btcec/v2", "github.com/decred/dcrd/dcrec/secp256k1/v4"] },
  { category: "WALLET_SOFTWARE", names: ["electrum", "@metamask/sdk", "@walletconnect/client"] },
  { category: "HARDWARE", names: ["trezor", "@trezor/connect", "trezor-connect", "@ledgerhq/connect-kit", "ledgerblue"] },
  { category: "NODE", names: ["github.com/ethereum/go-ethereum", "github.com/btcsuite/btcd"] },
];
