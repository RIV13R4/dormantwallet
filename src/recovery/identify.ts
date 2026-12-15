import { sha256 } from "@noble/hashes/sha2.js";
import { base64, createBase58check } from "@scure/base";
import { validateMnemonic } from "@scure/bip39";
import { wordlist } from "@scure/bip39/wordlists/english.js";

/** Names a backup by its content. Every signature here was read from the sources cited in docs/recovery.md.
 *  Nothing returned by this file may carry a key, a phrase or free text of the backup: only fixed sentences, counts and short checked identifiers. */
export type Check = { state: "ok" | "warn" | "bad" | "info"; text: string };
export type FormatId = "core-bdb" | "core-sqlite" | "core-dumpwallet" | "core-tool-dump" | "descriptors" | "electrum" | "electrum-encrypted" | "ethereum" | "blockchain" | "bitcoinj" | "armory" | "bip38" | "wif" | "bip39" | "zip" | "7z" | "unknown";
export type Found = { id: FormatId; name: string; software: string; encrypted: string; contains: string; checks: Check[] };

const b58check = createBase58check(sha256);
export const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
export const fileHash = (b: Uint8Array) => hex(sha256(b));
const ok = (text: string): Check => ({ state: "ok", text });
const warn = (text: string): Check => ({ state: "warn", text });
const bad = (text: string): Check => ({ state: "bad", text });
const info = (text: string): Check => ({ state: "info", text });
const test = (pass: boolean, yes: string, no: string): Check => (pass ? ok(yes) : bad(no));
const starts = (b: Uint8Array, sig: number[]) => sig.every((x, i) => b[i] === x);
const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);

function has(b: Uint8Array, needle: number[]) {
  for (let i = b.indexOf(needle[0]); i >= 0 && i + needle.length <= b.length; i = b.indexOf(needle[0], i + 1)) if (needle.every((x, j) => b[i + j] === x)) return true;
  return false;
}
/** Bitcoin Core writes the kind of record as a length byte and its name. */
const record = (b: Uint8Array, name: string) => has(b, [name.length, ...Array.from(name, (c) => c.charCodeAt(0))]);
function coreRecords(b: Uint8Array): Pick<Found, "encrypted" | "contains"> {
  const locked = record(b, "mkey") || record(b, "ckey") || record(b, "walletdescriptorckey");
  const open = record(b, "key") || record(b, "wkey") || record(b, "walletdescriptorkey");
  return {
    encrypted: locked ? "Yes: private keys need the wallet passphrase" : open ? "No encryption records found (a search, not a proof)" : "Not determined",
    contains: locked ? "Records of encrypted private keys" : open ? "Records of private keys WITHOUT encryption. Whoever has this file has the funds" : "No private key records were recognised: it may be empty, watch-only or damaged",
  };
}

function berkeley(b: Uint8Array): Found | null {
  if (b.length < 72) return null;
  const v = view(b), little = v.getUint32(12, true) === 0x00053162;
  if (!little && v.getUint32(12) !== 0x00053162) return null;
  const at = (o: number) => v.getUint32(o, little);
  const size = at(20), pages = at(32) + 1, sane = size >= 512 && size <= 65536 && (size & (size - 1)) === 0;
  const checks = [test(sane, `Page size is valid (${size} bytes).`, "The page size in the header is not valid: the header is damaged.")];
  if (sane) {
    const real = Math.floor(b.length / size);
    checks.push(real < pages ? bad(`Truncated: the header announces ${pages} pages and the file holds ${real}.`) : real > pages ? warn(`The file holds ${real} pages and the header announces ${pages}. Bitcoin Core may refuse it.`) : ok(`All ${pages} pages announced by the header are present.`));
    let wrong = 0;
    // Every page carries its own number at byte 8. Unused pages may be all zero.
    for (let p = 1; p < Math.min(real, pages); p++) { const o = p * size; if (at(o + 8) !== p && b.subarray(o, o + 26).some(Boolean)) wrong++; }
    checks.push(wrong ? bad(`${wrong} pages do not carry their own number: part of the file is damaged.`) : ok("Page numbers are in order."));
  }
  if (at(16) !== 9) checks.push(warn(`Berkeley DB btree version ${at(16)}; the migration code of Bitcoin Core only reads version 9.`));
  if (b[24]) checks.push(warn("The database uses Berkeley DB's own encryption, which Bitcoin Core does not support."));
  return { id: "core-bdb", name: "wallet.dat, Berkeley DB (legacy wallet)", software: "Bitcoin Core legacy wallets. Programs derived from it, for other coins, share this container, and the file header does not say which coin it is. Bitcoin Core can migrate its own to a descriptor wallet.", ...coreRecords(b), checks };
}

/** Application id of a SQLite wallet: the four bytes that start every message of its network. */
const APP_ID: Record<string, string> = { f9beb4d9: "Bitcoin", "0b110907": "Bitcoin testnet3", "1c163f28": "Bitcoin testnet4", fbc0b6db: "Litecoin" };
function sqlite(b: Uint8Array): Found | null {
  if (b.length < 100 || !starts(b, [0x53, 0x51, 0x4c, 0x69, 0x74, 0x65, 0x20, 0x66, 0x6f, 0x72, 0x6d, 0x61, 0x74, 0x20, 0x33, 0])) return null;
  const v = view(b), raw = v.getUint16(16), size = raw === 1 ? 65536 : raw, sane = size >= 512 && (size & (size - 1)) === 0;
  const net = APP_ID[hex(b.subarray(68, 72))];
  const checks = [test(sane, `Page size is valid (${size} bytes).`, "The page size in the header is not valid."), test(b[21] === 64 && b[22] === 32 && b[23] === 32, "Fixed header values are right.", "Fixed header values are wrong: the header is damaged.")];
  const pages = v.getUint32(28);
  // The page count is only reliable when both change counters agree.
  if (sane && pages && v.getUint32(24) === v.getUint32(92)) checks.push(b.length < pages * size ? bad(`Truncated: ${pages} pages announced, ${Math.floor(b.length / size)} present.`) : ok(`All ${pages} pages announced by the header are present.`));
  else if (sane) checks.push(b.length % size ? bad("The size is not a whole number of pages: probably truncated.") : info("The header does not give a reliable number of pages."));
  if (b[18] === 2 || b[19] === 2) checks.push(warn("The database uses a write-ahead log: recent changes may be in a companion file next to the original."));
  if (!net) return { id: "unknown", name: "SQLite database, not recognised as a wallet", software: "Unknown. Bitcoin Core marks its wallets with a network number, and this file has none that is known here.", encrypted: "Not determined", contains: "Not determined", checks };
  checks.push(ok(`Marked as a ${net} wallet.`));
  return { id: "core-sqlite", name: "wallet.dat, SQLite (descriptor wallet)", software: `${net === "Litecoin" ? "Litecoin Core" : "Bitcoin Core"} versions that support descriptor wallets. Network: ${net}.`, ...coreRecords(b), checks };
}

function armory(b: Uint8Array): Found | null {
  if (!starts(b, [0xba, 0x57, 0x41, 0x4c, 0x4c, 0x45, 0x54, 0])) return null;
  // Fixed header of format 1.0: 334 bytes of data, 512 of encryption settings, 237 of root key, 1024 unused.
  return { id: "armory", name: "Armory wallet", software: "Armory", encrypted: "Not determined here: Armory shows it when the wallet is opened", contains: "Armory wallets hold the root key and the address chain, unless they are watch-only", checks: [test(b.length >= 2107, "The complete header is present.", "Truncated: shorter than the fixed header of the format.")] };
}

function zip(b: Uint8Array): Found | null {
  if (!starts(b, [0x50, 0x4b, 3, 4])) return null;
  const v = view(b), checks: Check[] = [];
  let encrypted = "Not determined", end = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) if (v.getUint32(i, true) === 0x06054b50) { end = i; break; }
  if (end < 0) checks.push(bad("Truncated or damaged: the directory at the end of the archive is missing."));
  else {
    const total = v.getUint16(end + 10, true);
    let o = v.getUint32(end + 16, true), n = 0, locked = 0;
    while (n < total && o + 46 <= end && v.getUint32(o, true) === 0x02014b50) { n++; locked += v.getUint16(o + 8, true) & 1; o += 46 + v.getUint16(o + 28, true) + v.getUint16(o + 30, true) + v.getUint16(o + 32, true); }
    checks.push(total === 0xffff ? info("A very large archive: its directory was not checked.") : test(n === total, `The directory lists ${n} files and is complete.`, `The directory announces ${total} files and only ${n} entries can be read.`));
    encrypted = locked ? `Yes: ${locked} of ${n} files` : n ? "No" : encrypted;
  }
  return { id: "zip", name: "ZIP archive", software: "Any ZIP program. The wallet, if there is one, is inside", encrypted, contains: "Not examined: extract it and open the file inside", checks };
}

function crc32(b: Uint8Array) {
  let c = ~0;
  for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0); }
  return ~c >>> 0;
}
function sevenZip(b: Uint8Array): Found | null {
  if (!starts(b, [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c])) return null;
  const v = view(b);
  const checks = [test(b.length >= 32 && crc32(b.subarray(12, 32)) === v.getUint32(8, true), "Header checksum is right.", "Header checksum is wrong or the header is cut.")];
  if (checks[0].state === "ok") checks.push(test(32n + v.getBigUint64(12, true) + v.getBigUint64(20, true) <= BigInt(b.length), "The file is as long as its header announces.", "Truncated: shorter than its header announces."));
  return { id: "7z", name: "7z archive", software: "7-Zip and compatible programs. The wallet, if there is one, is inside", encrypted: "Not determined: 7-Zip asks for a password if it needs one", contains: "Not examined: extract it and open the file inside", checks };
}

/** Reads one level of a protobuf message: [field, value]. Throws when it runs past the end. */
function* fields(b: Uint8Array): Generator<[number, number | Uint8Array]> {
  let i = 0;
  const varint = () => {
    let n = 0, f = 1;
    for (let k = 0; k < 10; k++) { if (i >= b.length) throw new Error("cut"); const x = b[i++]; n += (x & 127) * f; f *= 128; if (x < 128) return n; }
    throw new Error("bad");
  };
  while (i < b.length) {
    const tag = varint(), wire = tag % 8, field = Math.floor(tag / 8);
    if (!field) throw new Error("bad");
    if (wire === 0) { yield [field, varint()]; continue; }
    const n = wire === 2 ? varint() : wire === 1 ? 8 : wire === 5 ? 4 : NaN;
    if (!(i + n <= b.length)) throw new Error("cut");
    yield [field, b.subarray(i, i + n)];
    i += n;
  }
}
function bitcoinj(b: Uint8Array): Found | null {
  if (b[0] !== 0x0a || b[1] > 60) return null;
  const net = String.fromCharCode(...b.subarray(2, 2 + b[1]));
  if (!/^org\.(bitcoin|litecoin|dogecoin)\.(production|test)$/.test(net)) return null;
  let keys = 0, locked = 0, open = 0, phrase = false, type = 1, whole = true;
  try {
    for (const [f, x] of fields(b)) {
      if (f === 5 && typeof x === "number") type = x;
      if (f !== 3 || typeof x === "number") continue;
      keys++;
      for (const [g, y] of fields(x)) {
        if (g === 1 && y === 3) phrase = true;
        if ((g === 2 || g === 8) && (y as Uint8Array).length) open++;
        if (g === 6 || g === 9) locked++;
      }
    }
  } catch { whole = false; }
  return {
    id: "bitcoinj", name: "bitcoinj wallet (protobuf)", software: `Programs built on bitcoinj. Network: ${net}.`,
    encrypted: type === 2 || locked ? "Yes: scrypt and AES" : whole ? "No" : "Not determined",
    contains: open ? `Private material WITHOUT encryption${phrase ? ", a recovery phrase included" : ""}. Whoever has this file has the funds` : locked ? `Encrypted private keys${phrase ? " and a recovery phrase" : ""}` : "No private keys were recognised: it may be watch-only",
    checks: [test(whole, `The structure can be read to the end (${keys} key records).`, `The structure breaks after ${keys} key records: the file is cut or damaged.`)],
  };
}

/** Text of a private key in wallet import format, or of a BIP38 encrypted key. Says only which of the two. */
export function keyText(token: string): { kind: "wif"; coin: string } | { kind: "bip38"; how: string } | null {
  if (token.length < 50 || token.length > 60) return null;
  let p: Uint8Array;
  try { p = b58check.decode(token); } catch { return null; }
  if (p.length === 39 && p[0] === 1 && ((p[1] === 0x42 && (p[2] & 0xc0) === 0xc0) || (p[1] === 0x43 && !(p[2] & 0xc0)))) return { kind: "bip38", how: p[1] === 0x42 ? "directly from a key" : "with an intermediate code" };
  const coin = ({ 128: "Bitcoin", 176: "Litecoin", 158: "Dogecoin", 239: "a test network" } as Record<number, string>)[p[0]];
  return coin && (p.length === 33 || (p.length === 34 && p[33] === 1)) ? { kind: "wif", coin } : null;
}

/** The look of those texts, without their checksum: for files with several, where saying which add up would be trying a list. */
const KEY_SHAPE = /^(?:[569][1-9A-HJ-NP-Za-km-z]{50}|[KLTQc][1-9A-HJ-NP-Za-km-z]{51}|6P[1-9A-HJ-NP-Za-km-z]{56})$/;

const str = (x: unknown): x is string => typeof x === "string";
const isHex = (x: unknown, size?: number): x is string => str(x) && /^([0-9a-f]{2})+$/i.test(x) && (!size || x.length === size * 2);
export function keystoreChecks(j: any): Check[] {
  const c = j?.crypto ?? j?.Crypto ?? {}, k = c.kdfparams ?? {};
  return [
    test(j?.version === 3, "Version 3.", "The version is not 3: this page can only check the password of version 3."),
    test(c.cipher === "aes-128-ctr" && isHex(c.cipherparams?.iv, 16), "Cipher and its starting value are right (aes-128-ctr).", "The cipher is not aes-128-ctr or its starting value is missing."),
    // Some old programs wrote keys without their leading zeros, so it can be shorter than 32 bytes.
    test(isHex(c.ciphertext) && c.ciphertext.length <= 64, "The encrypted key has the right length.", "The encrypted key is missing or has the wrong length."),
    test(isHex(c.mac, 32), "The password check value (MAC) is present.", "The password check value (MAC) is missing or has the wrong length."),
    test(isHex(k.salt) && k.dklen >= 32 && ((c.kdf === "scrypt" && k.n > 1 && k.r > 0 && k.p > 0) || (c.kdf === "pbkdf2" && k.c > 0 && k.prf === "hmac-sha256")), `Key derivation settings are complete (${c.kdf === "scrypt" ? "scrypt" : "pbkdf2"}).`, "Key derivation settings are missing or not supported."),
  ];
}

function descriptors(text: string): Found | null {
  const all = text.match(/\b(?:pk|pkh|wpkh|sh|wsh|tr|combo|addr|rawtr|multi|sortedmulti)\([^\s"]{10,}\)(?:#[a-z0-9]{8})?/g);
  // A call in a program looks the same: a descriptor holds a key or an address, which is one long word.
  if (!all?.some((d) => /[0-9A-Za-z]{26,}/.test(d))) return null;
  const secret = /[xt]prv[1-9A-HJ-NP-Za-km-z]{50,}/.test(text) || text.split(/[^1-9A-HJ-NP-Za-km-z]+/).some((t) => KEY_SHAPE.test(t));
  const sums = all.filter((d) => /#[a-z0-9]{8}$/.test(d)).length;
  return { id: "descriptors", name: "Output descriptors", software: "Bitcoin Core and other programs that import descriptors", encrypted: "No: descriptors are plain text", contains: secret ? "Descriptors WITH private keys, in plain text. Whoever has this file has the funds" : "Descriptors with public keys only: they can watch the wallet, not spend from it", checks: [info(`Descriptors: ${all.length}. With a checksum at the end: ${sums}. The checksum itself is not verified here; Bitcoin Core does it when importing.`)] };
}

const ethereum = (checks: Check[], address = false): Found => ({ id: "ethereum", name: "Ethereum keystore (Web3 Secret Storage)", software: "Geth, Clef and Ethereum wallets that import keystore JSON files", encrypted: "Yes: with the password of the file", contains: `One encrypted private key${address ? ". The file also states the address it belongs to" : ""}`, checks });
const blockchain = (checks: Check[]): Found => ({ id: "blockchain", name: "Blockchain.com wallet backup (wallet.aes.json)", software: "Blockchain.com (formerly Blockchain.info) wallet", encrypted: "Yes: with the main password of the wallet", contains: "The whole wallet, encrypted", checks });
function electrum(text: string, checks: Check[]): Found {
  const version = /"seed_version"\s*:\s*(\d{1,3})\b/.exec(text)?.[1], kind = /"wallet_type"\s*:\s*"(standard|imported|old|2fa|xpub|\d{1,2}of\d{1,2})"/.exec(text)?.[1], locked = /"use_encryption"\s*:\s*true/.test(text), old = !!version && Number(version) <= 4;
  if (version) checks.push(info(`File version ${version}${kind ? `, wallet type "${kind}"` : ""}. Open it with the same or a newer Electrum.`));
  return { id: "electrum", name: "Electrum wallet, readable file", software: old ? "Electrum before 2.0. Newer versions convert it" : "Electrum 2.0 or later", encrypted: locked ? "The file is readable; it declares that the seed and keys inside are encrypted with the wallet password" : "The file is readable; it does not declare that keys are encrypted", contains: `Wallet data in plain text${/"(seed|xprv|keypairs)"\s*:\s*["{]/.test(text) ? (locked ? ", with an encrypted seed or private keys" : ", with a seed or private keys that may be UNENCRYPTED") : ". No seed or private keys were recognised: it may be watch-only or use a hardware wallet"}`, checks };
}

function fromText(text: string): Found | null {
  const t = text.trim();
  if (!t) return null;
  if (t.length > 40 && /^[A-Za-z0-9+/]+={0,2}$/.test(t)) {
    const head = String.fromCharCode(...base64.decode(t.slice(0, 8))).slice(0, 4);
    if (head === "BIE1" || head === "BIE2") {
      let whole = true;
      try { base64.decode(t); } catch { whole = false; }
      return { id: "electrum-encrypted", name: "Electrum wallet, encrypted file", software: "Electrum versions that support encrypted wallet files", encrypted: head === "BIE2" ? "Yes: opened with the hardware wallet that created it" : "Yes: the whole file, with the wallet password", contains: "The whole wallet, encrypted", checks: [test(whole, "The text is complete base64.", "The text is not complete base64: probably cut.")] };
    }
  }
  if (t[0] === "{" || t[0] === "[") {
    let j: any = null;
    try { j = JSON.parse(t); } catch { /* handled below */ }
    if ((j?.crypto ?? j?.Crypto)?.ciphertext !== undefined) return ethereum([ok("Valid JSON."), ...keystoreChecks(j)], str(j.address));
    if (j && str(j.payload) && j.pbkdf2_iterations !== undefined) {
      let n = -1;
      try { n = base64.decode(j.payload).length; } catch { /* stays -1 */ }
      return blockchain([ok("Valid JSON."), test(n >= 32 && n % 16 === 0, "The encrypted part is complete base64 in whole AES blocks.", "The encrypted part is cut or damaged."), j.version === 2 || j.version === 3 ? ok(`Wrapper version ${j.version}.`) : warn("The wrapper version is not 2 or 3.")]);
    }
    if (/"(seed_version|wallet_type)"\s*:/.test(t) && /"(keystore|master_public_keys|accounts|addresses|x1\/)"\s*:/.test(t)) return electrum(t, [j ? ok("Valid JSON.") : warn("Not a single JSON document. Recent Electrum versions can add changes at the end of the file, so this is either normal or a sign of damage. Electrum can tell.")]);
    const d = descriptors(t);
    if (d) return { ...d, checks: [j ? ok("Valid JSON.") : bad("Broken JSON: the file is cut or damaged."), ...d.checks] };
    if (j) return null;
    if (/"ciphertext"/.test(t) && /"(kdf|cipherparams)"/.test(t)) return ethereum([bad("Broken JSON: the file is cut or damaged.")]);
    if (/"pbkdf2_iterations"/.test(t)) return blockchain([bad("Broken JSON: the file is cut or damaged.")]);
  }
  if (t.startsWith("BITCOIN_CORE_WALLET_DUMP,")) return { id: "core-tool-dump", name: "Bitcoin Core wallet tool dump", software: "The wallet tool of Bitcoin Core, which also rebuilds a wallet from it", encrypted: "Not determined: the records are copied as they were in the wallet", contains: "All the records of a wallet, in hexadecimal. Treat it as if it held private keys", checks: [test(/\nchecksum,[0-9a-f]{64}$/.test(t), "The closing checksum line is present (its value is not verified here).", "Cut: the closing checksum line is missing.")] };
  if (t.startsWith("# Wallet dump created by ")) {
    const by = /^# Wallet dump created by ((?:Bitcoin|Litecoin|Dogecoin)(?: Core)? v\d[0-9.]{1,12})/.exec(t)?.[1];
    return { id: "core-dumpwallet", name: "Bitcoin Core dumpwallet text", software: `Legacy wallets of Bitcoin Core and programs derived from it${by ? `. Written by ${by}` : ""}`, encrypted: "No: plain text", contains: "Private keys in plain text. Whoever has this file has the funds", checks: [test(/# End of dump$/.test(t), "The closing line is present.", "Cut: the closing line is missing.")] };
  }
  const d = descriptors(t);
  if (d) return d;
  const [whole, ...lines] = [t, ...t.split(/\r?\n/)].map((l) => l.trim().toLowerCase().split(/\s+/)).map((w) => (w.length >= 12 && w.length <= 24 && w.length % 3 === 0 && w.every((x) => wordlist.includes(x)) ? w.join(" ") : ""));
  const adds = (phrase: string) => !!phrase && validateMnemonic(phrase, wordlist);
  // One phrase can be written in several lines.
  const phrases = adds(whole) ? [whole] : [...new Set(lines.filter(Boolean))];
  if (!phrases.length && whole) phrases.push(whole);
  // Saying whether one of several adds up would turn the page into a way of trying a list of candidates.
  if (phrases.length > 1) return { id: "bip39", name: "Several possible recovery phrases in a text file", software: "Any wallet that accepts BIP39 phrases, provided it uses the same derivation paths", encrypted: "No: plain text", contains: "Text with the form of recovery phrases. Whoever has this file may have the funds", checks: [info(`Lines with the form of a phrase: ${phrases.length}. They are not checked as a list. Type your own phrase in the next section.`)] };
  if (phrases.length) {
    const valid = adds(phrases[0]);
    return { id: "bip39", name: "Recovery phrase in a text file", software: "Any wallet that accepts BIP39 phrases, provided it uses the same derivation paths", encrypted: "No: plain text", contains: "A recovery phrase in plain text. Whoever has this file has the funds", checks: [valid ? ok("Word list, length and checksum agree with BIP39.") : warn("The words are in the BIP39 list but the checksum is wrong. It may be an Electrum phrase, which uses the same words with other rules, or have a mistake.")] };
  }
  const tokens = [...new Set(t.length < 200_000 ? t.split(/[^1-9A-HJ-NP-Za-km-z]+/) : [])], shaped = tokens.filter((x) => KEY_SHAPE.test(x));
  if (shaped.length > 1) {
    const sealed = shaped.filter((x) => x.startsWith("6P") && x.length === 58).length, plain = shaped.length - sealed;
    return { id: plain ? "wif" : "bip38", name: "Several private keys in a text file", software: "Wallets that import or sweep private keys of their coin", encrypted: plain ? `No: plain text${sealed ? ", except the BIP38 keys" : ""}` : "Yes: each with its own passphrase", contains: `Texts with the form of a private key in plain text: ${plain}. Of a BIP38 encrypted key: ${sealed}. Whoever has this file may have the funds`, checks: [info("The checksums are not verified when there is more than one.")] };
  }
  const keys = tokens.map(keyText).filter((x) => x !== null);
  const locked = keys.filter((x) => x.kind === "bip38"), open = keys.filter((x) => x.kind === "wif");
  if (locked.length) return { id: "bip38", name: "BIP38 encrypted private key", software: "Wallets that import BIP38 keys", encrypted: "Yes: with its own passphrase", contains: `Encrypted private keys: ${locked.length}${open.length ? `. Also, WITHOUT encryption: ${open.length}` : ""}`, checks: [ok(`Checksum is right. Made ${locked[0].how}.`)] };
  if (open.length) return { id: "wif", name: "Private key in wallet import format (WIF)", software: `Wallets of ${open[0].coin} that import or sweep private keys`, encrypted: "No: plain text", contains: `Private keys in plain text: ${open.length}. Whoever has this file has the funds`, checks: [ok("Checksum is right.")] };
  return null;
}

export function identify(b: Uint8Array): Found {
  const unknown = (check: Check): Found => ({ id: "unknown", name: "Not recognised", software: "Unknown", encrypted: "Not determined", contains: "Not determined", checks: [check] });
  if (!b.length) return unknown(bad("The file is empty."));
  const binary = berkeley(b) ?? sqlite(b) ?? armory(b) ?? zip(b) ?? sevenZip(b) ?? bitcoinj(b);
  if (binary) return binary;
  if (!b.some(Boolean)) return unknown(bad("The file contains only zeros: its content is lost in this copy."));
  let text = "";
  try { if (b.length <= 32 * 2 ** 20) text = new TextDecoder("utf-8", { fatal: true }).decode(b); } catch { /* not text */ }
  return fromText(text) ?? unknown(info("No documented signature of the formats this page knows. A file encrypted as a whole also looks like this."));
}
