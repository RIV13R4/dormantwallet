import { createHash } from "node:crypto";
import { base58check } from "./address";

const sha = (b: Buffer) => createHash("sha256").update(b).digest();
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

/** Nodes answer in either form: base58check ("T...") or 21 bytes of hex that start with 41. One canonical form: base58check. */
export function normalizeTron(input: string): string | null {
  const a = input.trim();
  if (/^41[0-9a-f]{40}$/i.test(a)) {
    const body = Buffer.from(a, "hex");
    let n = BigInt(`0x${Buffer.concat([body, sha(sha(body)).subarray(0, 4)]).toString("hex")}`);
    let text = "";
    for (; n > 0n; n /= 58n) text = B58[Number(n % 58n)] + text;
    return text;
  }
  const body = base58check(a);
  return body?.length === 21 && body[0] === 0x41 ? a : null;
}

/** The 20 bytes a contract sees, in hex. Only for addresses that passed normalizeTron. */
export const tronBytes = (address: string) => base58check(address)!.subarray(1).toString("hex");
