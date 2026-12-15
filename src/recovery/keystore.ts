import { pbkdf2Async } from "@noble/hashes/pbkdf2.js";
import { scryptAsync } from "@noble/hashes/scrypt.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { keccak_256 } from "@noble/hashes/sha3.js";
import { hex, keystoreChecks } from "./identify";

const raw = (h: string) => Uint8Array.from(h.match(/../g)!, (x) => parseInt(x, 16));
const within = (x: unknown, min: number, max: number) => Number.isInteger(x) && (x as number) >= min && (x as number) <= max;

/** Why this file cannot be checked here, or null. The limits stop a hostile file from using all the memory. */
export function keystoreProblem(j: any): string | null {
  const bad = keystoreChecks(j).find((c) => c.state === "bad");
  if (bad) return bad.text;
  const c = j.crypto ?? j.Crypto, k = c.kdfparams;
  if (!within(k.dklen, 32, 64)) return "The length of the derived key is out of range.";
  if (c.kdf === "pbkdf2") return within(k.c, 1, 10_000_000) ? null : "The number of rounds is out of range.";
  return within(k.n, 2, 2 ** 20) && (k.n & (k.n - 1)) === 0 && within(k.r, 1, 64) && within(k.p, 1, 16) && k.n * k.r * 128 <= 2 ** 29 ? null : "The scrypt settings ask for too much memory or are not valid.";
}

/** One password, one answer. Compares the MAC of the file and never decrypts the key. */
export async function checkPassword(j: any, password: string, onProgress?: (part: number) => void): Promise<boolean> {
  const problem = keystoreProblem(j);
  if (problem) throw new Error(problem);
  const c = j.crypto ?? j.Crypto, k = c.kdfparams, secret = new TextEncoder().encode(password), salt = raw(k.salt);
  const dk = c.kdf === "scrypt" ? await scryptAsync(secret, salt, { N: k.n, r: k.r, p: k.p, dkLen: k.dklen, onProgress }) : await pbkdf2Async(sha256, secret, salt, { c: k.c, dkLen: k.dklen });
  const body = new Uint8Array(16 + c.ciphertext.length / 2);
  body.set(dk.subarray(16, 32));
  body.set(raw(c.ciphertext), 16);
  const right = hex(keccak_256(body)) === c.mac.toLowerCase();
  dk.fill(0); body.fill(0); secret.fill(0);
  return right;
}

/** Seconds to wait after the nth wrong password: 2, 4, 8... up to five minutes. */
export const waitAfter = (wrong: number) => (wrong ? Math.min(300, 2 ** wrong) : 0);
