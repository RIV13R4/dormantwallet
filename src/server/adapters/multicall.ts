/** Multicall3, deployed at this address on Ethereum and most compatible chains. */
export const MULTICALL = "0xca11bde05977b3631167028862be2a173976ca11";

const word = (n: number) => n.toString(16).padStart(64, "0");
const TUPLE = 192; // address, allowFailure, offset, length, 36 bytes of call data padded to 64
const RESULT = 128; // success, offset, length, value

/** aggregate3([{ multicall, true, getEthBalance(address) }, ...]): many balances in a single eth_call. */
export function encodeBalances(addresses: string[]): string {
  const n = addresses.length;
  return `0x82ad56cb${word(32)}${word(n)}${addresses.map((_, i) => word(n * 32 + i * TUPLE)).join("")}${addresses.map((a) =>
    `${MULTICALL.slice(2).padStart(64, "0")}${word(1)}${word(96)}${word(36)}4d2301cc${a.slice(2).padStart(64, "0")}${"0".repeat(56)}`).join("")}`;
}

export function decodeBalances(data: string, n: number): bigint[] {
  const hex = data.slice(2);
  const at = (byte: number) => BigInt(`0x${hex.slice(byte * 2, byte * 2 + 64)}`);
  if (hex.length !== 2 * (64 + n * (32 + RESULT)) || at(32) !== BigInt(n)) throw new Error("Unexpected multicall answer");
  return Array.from({ length: n }, (_, i) => {
    const start = 64 + n * 32 + i * RESULT;
    if (at(start) !== 1n) throw new Error("A balance call failed");
    return at(start + 96);
  });
}
