import { createHash } from "node:crypto";

const sha = (b: Buffer) => createHash("sha256").update(b).digest();
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

export function base58check(text: string): Buffer | null {
  if (!text || text.length > 64) return null;
  let n = 0n;
  for (const c of text) {
    const i = B58.indexOf(c);
    if (i < 0) return null;
    n = n * 58n + BigInt(i);
  }
  const zeros = /^1*/.exec(text)![0].length;
  const hex = n === 0n ? "" : n.toString(16);
  const raw = Buffer.concat([Buffer.alloc(zeros), Buffer.from(hex.length % 2 ? `0${hex}` : hex, "hex")]);
  if (raw.length < 5) return null;
  const body = raw.subarray(0, -4);
  return sha(sha(body)).subarray(0, 4).equals(raw.subarray(-4)) ? body : null;
}

/** Address of a pay-to-public-key script: push of a 33 or 65 byte key, then OP_CHECKSIG. */
export function p2pkAddress(script: string): string | undefined {
  const m = /^(?:21([0-9a-f]{66})|41([0-9a-f]{130}))ac$/i.exec(script);
  if (!m) return undefined;
  const body = Buffer.concat([Buffer.from([0]), createHash("ripemd160").update(sha(Buffer.from(m[1] ?? m[2], "hex"))).digest()]);
  const raw = Buffer.concat([body, sha(sha(body)).subarray(0, 4)]);
  let n = BigInt(`0x${raw.toString("hex")}`);
  let text = "";
  for (; n > 0n; n /= 58n) text = B58[Number(n % 58n)] + text;
  for (const b of raw) { if (b) break; text = `1${text}`; }
  return text;
}

const B32 = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
export function isSegwit(text: string, hrp: string): boolean {
  const a = text.toLowerCase();
  if ((text !== a && text !== text.toUpperCase()) || !a.startsWith(`${hrp}1`) || a.length > 90) return false;
  const data = [...a.slice(hrp.length + 1)].map((c) => B32.indexOf(c));
  if (data.length < 8 || data.includes(-1)) return false;
  const codes = [...hrp].map((c) => c.charCodeAt(0));
  let chk = 1;
  for (const v of [...codes.map((c) => c >> 5), 0, ...codes.map((c) => c & 31), ...data]) {
    const top = chk >>> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3].forEach((g, i) => { if ((top >> i) & 1) chk ^= g; });
  }
  return (chk >>> 0) === (data[0] === 0 ? 1 : 0x2bc830a3);
}

/** Canonical form of a Bitcoin mainnet address, or null when the checksum fails. */
export function normalizeBitcoin(input: string): string | null {
  const a = input.trim();
  if (/^bc1/i.test(a)) return isSegwit(a, "bc") ? a.toLowerCase() : null;
  const body = base58check(a);
  return body && body.length === 21 && (body[0] === 0 || body[0] === 5) ? a : null;
}

export function normalizeEvm(input: string): string | null {
  const a = input.trim().toLowerCase();
  return /^0x[0-9a-f]{40}$/.test(a) ? a : null;
}
