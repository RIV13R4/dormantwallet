import { createHash } from "node:crypto";
import { createBase58check } from "@scure/base";
import { base58check, isSegwit } from "./address";

const encode = createBase58check((b) => createHash("sha256").update(b).digest()).encode;

/**
 * Canonical form of a Litecoin address, or null. Script addresses exist in two spellings of the same thing:
 * the old 3... and the current M..., which is what the explorer returns, so 3... is converted.
 * MWEB addresses (ltcmweb1...) never appear on the public chain and ltc1g/ltc1f are its internal outputs, not wallets.
 */
export function normalizeLitecoin(input: string): string | null {
  const a = input.trim();
  if (/^ltc1/i.test(a)) return /^ltc1[qp]/i.test(a) && isSegwit(a, "ltc") ? a.toLowerCase() : null;
  const body = base58check(a);
  if (body?.length !== 21) return null;
  if (body[0] === 0x05) return encode(Uint8Array.from([0x32, ...body.subarray(1)]));
  return body[0] === 0x30 || body[0] === 0x32 ? a : null;
}

/** Dogecoin has only D... (key) and 9.../A... (script) addresses. */
export function normalizeDogecoin(input: string): string | null {
  const a = input.trim();
  const body = base58check(a);
  return body?.length === 21 && (body[0] === 0x1e || body[0] === 0x16) ? a : null;
}
