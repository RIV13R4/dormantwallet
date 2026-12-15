import { base58 } from "@scure/base";
import { ed25519 } from "@noble/curves/ed25519.js";

/** Canonical form of a Solana address (32 bytes in base58), or null. There is no checksum: a typing mistake can pass. */
export function normalizeSolana(input: string): string | null {
  const a = input.trim();
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a)) return null;
  return base58.decode(a).length === 32 ? a : null;
}

/**
 * Ordinary wallets are public keys: points of the ed25519 curve. Addresses derived by a program are chosen
 * outside the curve, so no key exists for them and the program moves their funds without their signature.
 */
export function isOnCurve(address: string): boolean {
  try { ed25519.Point.fromBytes(base58.decode(address), true); return true; } catch { return false; }
}
