import { ed25519 } from "@noble/curves/ed25519.js";
import { schnorr, secp256k1 } from "@noble/curves/secp256k1.js";
import { hmac } from "@noble/hashes/hmac.js";
import { ripemd160 } from "@noble/hashes/legacy.js";
import { sha256, sha512 } from "@noble/hashes/sha2.js";
import { keccak_256 } from "@noble/hashes/sha3.js";
import { base58, bech32, bech32m, createBase58check } from "@scure/base";
import { HDKey } from "@scure/bip32";
import { mnemonicToSeedSync, validateMnemonic } from "@scure/bip39";
import { wordlist } from "@scure/bip39/wordlists/english.js";
import { hex } from "./identify";

/** Phrase check and the comparison with ONE address of its owner. Nothing here completes a phrase, takes a list, or returns a private key. */
const b58check = createBase58check(sha256);
const bytes = (...parts: (Uint8Array | number[])[]) => Uint8Array.from(parts.flatMap((p) => Array.from(p)));
const hash160 = (b: Uint8Array) => ripemd160(sha256(b));
export const PER_PATH = 20;

export const cleanPhrase = (text: string) => text.normalize("NFKD").trim().toLowerCase().split(/\s+/).filter(Boolean);
/** Says what is wrong, never what would be right: no suggestions, no completion. */
export function checkPhrase(text: string): { ok: boolean; message: string } {
  const words = cleanPhrase(text), no = (message: string) => ({ ok: false, message });
  if (!words.length) return no("Type the phrase.");
  if (words.length > 24) return no(`There are ${words.length} words. A phrase has 24 at most; check one phrase only.`);
  const wrong = words.flatMap((w, i) => (wordlist.includes(w) ? [] : [i + 1]));
  if (wrong.length) return no(`Not in the English BIP39 word list: word${wrong.length > 1 ? "s" : ""} number ${wrong.join(", ")}. Compare with your original copy.`);
  if (words.length < 12 || words.length % 3) return no(`Number of words: ${words.length}. A BIP39 phrase has 12, 15, 18, 21 or 24.`);
  if (!validateMnemonic(words.join(" "), wordlist)) return no("All the words are in the list, but the checksum is wrong: a word is mistaken or out of order, or this is not a BIP39 phrase. Electrum phrases use the same words with other rules; open those in Electrum.");
  return { ok: true, message: `Valid BIP39 phrase of ${words.length} words.` };
}

export type Kind = "pkh" | "sh-wpkh" | "wpkh" | "tr" | "evm" | "tron" | "solana";
export type Coin = "Bitcoin" | "Litecoin" | "Dogecoin" | "Ethereum / EVM" | "TRON" | "Solana";
type Option = { coin: Coin; kind: Kind };
export type Target = { payload: string; options: Option[] };

const LEGACY: Record<number, Option[]> = {
  0: [{ coin: "Bitcoin", kind: "pkh" }], 48: [{ coin: "Litecoin", kind: "pkh" }], 30: [{ coin: "Dogecoin", kind: "pkh" }], 65: [{ coin: "TRON", kind: "tron" }], 50: [{ coin: "Litecoin", kind: "sh-wpkh" }],
  // Litecoin accepts two prefixes for script addresses, and one of them is Bitcoin's.
  5: [{ coin: "Bitcoin", kind: "sh-wpkh" }, { coin: "Litecoin", kind: "sh-wpkh" }],
};
/** Reads an address into what it commits to, so that upper case, checksummed case and both Litecoin prefixes compare equal. */
export function readAddress(input: string): Target | { error: string } {
  const a = input.trim(), fail = { error: "This is not a valid address of Bitcoin, Litecoin, Dogecoin, Ethereum / EVM, TRON or Solana. Check that it was copied whole." };
  if (!a) return { error: "Type the address." };
  if (/[\s,;]/.test(a)) return { error: "Type one address only." };
  if (a.length > 100) return fail;
  if (/^0x[0-9a-f]{40}$/i.test(a)) {
    const h = a.slice(2).toLowerCase();
    if (a.slice(2) !== h && a.slice(2) !== h.toUpperCase() && a.slice(2) !== evmText(h).slice(2)) return { error: "The capital letters of this address do not match its checksum (EIP-55): there is a typing mistake." };
    return { payload: h, options: [{ coin: "Ethereum / EVM", kind: "evm" }] };
  }
  const coin = /^bc1/i.test(a) ? "Bitcoin" : /^ltc1/i.test(a) ? "Litecoin" : null;
  if (coin) {
    for (const [codec, version, size, kind] of [[bech32, 0, 20, "wpkh"], [bech32m, 1, 32, "tr"]] as const) {
      try {
        const { prefix, words } = codec.decode(a as `${string}1${string}`), program = codec.fromWords(words.slice(1));
        if (prefix !== (coin === "Bitcoin" ? "bc" : "ltc") || words[0] !== version) continue;
        if (program.length !== size) return { error: "The address is valid, but it belongs to a script (multisignature, for example). Those cannot be derived from one phrase alone." };
        if (kind === "tr" && coin === "Litecoin") return { error: "Taproot addresses of Litecoin are not supported here." };
        return { payload: hex(program), options: [{ coin, kind }] };
      } catch { /* the other encoding, or not valid */ }
    }
    return fail;
  }
  try { const p = b58check.decode(a); if (p.length === 21 && LEGACY[p[0]]) return { payload: hex(p.subarray(1)), options: LEGACY[p[0]] }; } catch { /* Solana addresses have no checksum */ }
  try { const p = base58.decode(a); if (p.length === 32) return { payload: hex(p), options: [{ coin: "Solana", kind: "solana" }] }; } catch { /* not base58 */ }
  return fail;
}

/** The hash or key that an address of this kind commits to. */
export function payloadOf(kind: Kind, publicKey: Uint8Array): Uint8Array {
  if (kind === "solana") return publicKey;
  if (kind === "evm" || kind === "tron") return keccak_256(secp256k1.Point.fromBytes(publicKey).toBytes(false).subarray(1)).subarray(12);
  if (kind === "tr") {
    // BIP86: the key with an even Y, tweaked with its own hash and no script.
    const x = publicKey.subarray(1), tweak = secp256k1.Point.Fn.fromBytes(schnorr.utils.taggedHash("TapTweak", x));
    return secp256k1.Point.fromBytes(bytes([2], x)).add(secp256k1.Point.BASE.multiply(tweak)).toBytes(true).subarray(1);
  }
  return kind === "sh-wpkh" ? hash160(bytes([0, 20], hash160(publicKey))) : hash160(publicKey);
}
/** Capital letters of EIP-55. */
function evmText(h: string) {
  const k = hex(keccak_256(new TextEncoder().encode(h)));
  return `0x${[...h].map((c, i) => (parseInt(k[i], 16) > 7 ? c.toUpperCase() : c)).join("")}`;
}
export function addressText(coin: Coin, kind: Kind, p: Uint8Array): string {
  if (kind === "evm") return evmText(hex(p));
  if (kind === "solana") return base58.encode(p);
  const hrp = coin === "Litecoin" ? "ltc" : "bc";
  if (kind === "wpkh") return bech32.encode(hrp, [0, ...bech32.toWords(p)]);
  if (kind === "tr") return bech32m.encode(hrp, [1, ...bech32m.toWords(p)]);
  const version = kind === "tron" ? 65 : kind === "sh-wpkh" ? (coin === "Litecoin" ? 50 : 5) : coin === "Bitcoin" ? 0 : coin === "Litecoin" ? 48 : 30;
  return b58check.encode(bytes([version], p));
}

/** SLIP-0010 for ed25519: 32 bytes of key and 32 of chain code. Only hardened steps exist. */
export function ed25519Node(seed: Uint8Array, path: number[]) {
  let node = hmac(sha512, new TextEncoder().encode("ed25519 seed"), seed);
  for (const i of path) {
    const n = i + 2 ** 31, next = hmac(sha512, node.subarray(32), bytes([0], node.subarray(0, 32), [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]));
    node.fill(0);
    node = next;
  }
  return node;
}

const COIN_TYPE: Record<Coin, number> = { Bitcoin: 0, Litecoin: 2, Dogecoin: 3, "Ethereum / EVM": 60, TRON: 195, Solana: 501 };
const PURPOSE: Partial<Record<Kind, number>> = { "sh-wpkh": 49, wpkh: 84, tr: 86 };
/** Where each kind of address is looked for. The star is the index. */
export function pathsFor(coin: Coin, kind: Kind): string[] {
  const base = `m/${PURPOSE[kind] ?? 44}'/${COIN_TYPE[coin]}'`;
  if (kind === "solana") return [`${base}/*'/0'`, `${base}/*'`, base];
  return kind === "evm" || kind === "tron" ? [`${base}/0'/0/*`] : [`${base}/0'/0/*`, `${base}/0'/1/*`];
}

export type Derived = { coin: Coin; path: string; index: number; address: string };
/** Public addresses of one kind. Private nodes are wiped as soon as their public key is read. */
export function deriveAddresses(words: string[], passphrase: string, coin: Coin, kind: Kind): Derived[] {
  const seed = mnemonicToSeedSync(words.join(" "), passphrase), out: Derived[] = [];
  const root = kind === "solana" ? null : HDKey.fromMasterSeed(seed);
  for (const pattern of pathsFor(coin, kind)) {
    const parent = root?.derive(pattern.slice(0, -2));
    for (let i = 0; i < (pattern.includes("*") ? PER_PATH : 1); i++) {
      const path = pattern.replace("*", String(i));
      let key: Uint8Array;
      if (parent) {
        const child = parent.deriveChild(i);
        key = child.publicKey!.slice();
        child.wipePrivateData();
      } else {
        const node = ed25519Node(seed, path.split("/").slice(1).map((x) => parseInt(x)));
        key = ed25519.getPublicKey(node.subarray(0, 32));
        node.fill(0);
      }
      out.push({ coin, path, index: i, address: addressText(coin, kind, payloadOf(kind, key)) });
    }
    parent?.wipePrivateData();
  }
  root?.wipePrivateData();
  seed.fill(0);
  return out;
}

/** One phrase against one address typed by its owner. */
export function compare(phrase: string, passphrase: string, target: Target): { match: Derived | null; tried: Derived[] } {
  if (!checkPhrase(phrase).ok) throw new Error("The phrase is not valid.");
  const tried = target.options.flatMap(({ coin, kind }) => deriveAddresses(cleanPhrase(phrase), passphrase, coin, kind));
  return { tried, match: tried.find((d) => { const r = readAddress(d.address); return "payload" in r && r.payload === target.payload; }) ?? null };
}
