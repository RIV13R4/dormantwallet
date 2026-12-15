import { describe, expect, it } from "vitest";
import { normalizeBitcoin, normalizeEvm, p2pkAddress } from "@/server/domain/address";
import { assess, classify, rateConfidence, YEAR_MS } from "@/server/domain/dormancy";
import { countHeights, passPlan } from "@/server/domain/passes";
import { formatUnits, parseDecimal, valueOf } from "@/server/domain/units";

const now = new Date("2026-12-15T00:00:00Z");
const ago = (y: number) => new Date(now.getTime() - y * YEAR_MS);

describe("units", () => {
  it("keeps every digit of large balances", () => {
    expect(formatUnits(123456789012345678901234567890n, 18)).toBe("123,456,789,012.34567890123456789");
    expect(formatUnits(1n, 8)).toBe("0.00000001");
    expect(formatUnits(-150000000n, 8)).toBe("-1.5");
    expect(formatUnits(0n, 8)).toBe("0");
    expect(formatUnits(1000n, 0)).toBe("1,000");
  });
  it("values with integer arithmetic, truncating to cents", () => {
    expect(valueOf(100000000n, 8, "42025")).toBe("42025.00");
    expect(valueOf(1n, 8, "42025")).toBe("0.00");
    expect(valueOf(3n * 10n ** 17n, 18, "1300.13")).toBe("390.03");
    expect(valueOf(0n, 18, "1300.13")).toBe("0.00");
  });
  it("parses exponents and rejects anything else", () => {
    expect(parseDecimal("1.5e-7", 10)).toBe(1500n);
    expect(parseDecimal("2e3", 2)).toBe(200000n);
    expect(() => parseDecimal("NaN", 2)).toThrow();
  });
});

describe("dormancy", () => {
  it("classifies on the boundaries", () => {
    expect(classify(null, now)).toBe("UNASSESSED");
    expect(classify(ago(0.99), now)).toBe("ACTIVE");
    expect(classify(ago(1), now)).toBe("DORMANT");
    expect(classify(ago(3), now)).toBe("LONG_DORMANT");
    expect(classify(ago(5), now)).toBe("DEEP_DORMANT");
    expect(classify(ago(10), now)).toBe("ANCIENT");
    expect(classify(ago(3), now, { dormant: 2, long: 4, deep: 6, ancient: 8 })).toBe("DORMANT");
  });
  const base = { firstActivityAt: ago(12), lastActivityAt: ago(11), lastIncomingAt: ago(11), lastOutgoingAt: ago(11), neverSpent: false, txCount: 3, seenFirstAt: ago(11) };
  it("scores long silence near 100 and recent use near 0", () => {
    expect(assess(base, now).score).toBeGreaterThanOrEqual(95);
    expect(assess({ ...base, lastActivityAt: ago(0), lastIncomingAt: ago(0), lastOutgoingAt: ago(0), txCount: 5000 }, now).score).toBeLessThanOrEqual(2);
  });
  it("does not treat receiving as spending", () => {
    const dusted = assess({ ...base, lastActivityAt: ago(0.1), lastIncomingAt: ago(0.1) }, now);
    expect(dusted).toMatchObject({ classification: "ACTIVE", spendClass: "ANCIENT" });
    expect(dusted.score).toBeGreaterThan(55);
    expect(dusted.components.find((c) => c.key === "spending")!.value).toBe(1);
  });
  it("leaves an unknown last spend unknown instead of guessing", () => {
    const r = assess({ ...base, lastOutgoingAt: null, neverSpent: null }, now);
    expect(r.components.find((c) => c.key === "spending")!.value).toBeNull();
    expect(rateConfidence({ lastActivityAt: ago(2), complete: true, reconciled: true, neverSpent: null, lastOutgoingAt: null })).toBe("LOW");
  });
  it("needs a complete and matching history for high confidence", () => {
    const e = { lastActivityAt: ago(2), neverSpent: true, lastOutgoingAt: null };
    expect(rateConfidence({ ...e, complete: true, reconciled: true })).toBe("HIGH");
    expect(rateConfidence({ ...e, complete: true, reconciled: false })).toBe("MEDIUM");
  });
});

describe("historical passes", () => {
  it("cover every block exactly once", () => {
    const seen = new Map<number, number>();
    for (let n = 0, p = passPlan(0, 64); p; p = passPlan(++n, 64)) {
      let c = 0;
      for (let h = p.from; h <= 1000; h += p.step) { seen.set(h, (seen.get(h) ?? 0) + 1); c++; }
      expect(countHeights(p.from, 1000, p.step)).toBe(c);
    }
    expect(seen.size).toBe(1001);
    expect([...seen.values()].every((v) => v === 1)).toBe(true);
  });
});

describe("addresses", () => {
  it("accepts valid Bitcoin addresses of every type", () => {
    for (const a of ["1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa", "3P14159f73E4gFr7JterCCQh9QjiTjiZrG", "bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4", "bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqzk5jj0"]) expect(normalizeBitcoin(a)).toBe(a);
  });
  it("rejects typos and other networks", () => {
    for (const a of ["1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNb", "bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t5", "mipcBbFg9gMiCh81Kj8tqqdgoZub1ZJRfn", "", "0".repeat(5000)]) expect(normalizeBitcoin(a)).toBeNull();
  });
  it("derives the address of the genesis block public key", () => {
    expect(p2pkAddress("4104678afdb0fe5548271967f1a67130b7105cd6a828e03909a67962e0ea1f61deb649f6bc3f4cef38c4f35504e51ec112de5c384df7ba0b8d578a4c702b6bf11d5fac")).toBe("1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa");
    expect(p2pkAddress("76a9")).toBeUndefined();
  });
  it("lowercases Ethereum addresses", () => {
    expect(normalizeEvm("0xde0B295669a9FD93d5F28D9Ec85E40f4cb697BAe")).toBe("0xde0b295669a9fd93d5f28d9ec85e40f4cb697bae");
    expect(normalizeEvm("0x123")).toBeNull();
  });
});
