/**
 * ECDSA signature analysis on secp256k1 signatures.
 *
 * All findings describe patterns observable from public data.
 * This module never derives, tests or suggests private keys.
 *
 * secp256k1 curve order:
 *   n = 0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141
 */
import type { EcdsaFinding, EcdsaResult, Sig } from "./types";

const N = 0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141n;
const HALF_N = N >> 1n;
/** r < 2^128 means k was extremely small relative to n (probability ~1/2^128 by chance). */
const WEAK_THRESHOLD = 1n << 128n;

function toBigInt(hex: string): bigint {
  if (!hex || hex.length === 0) return 0n;
  return BigInt("0x" + hex.padStart(1, "0"));
}

function abbr(hash: string) {
  return hash.length > 20 ? `${hash.slice(0, 10)}…${hash.slice(-8)}` : hash;
}

export function analyzeSignatures(
  sigs: Sig[],
  txCount: number,
  partial: boolean,
  network: string,
): EcdsaResult {
  const findings: EcdsaFinding[] = [];

  if (sigs.length === 0) {
    return {
      txCount, sigCount: 0, partial, findings,
      note: "No ECDSA signatures were found in the outgoing transactions. The address may only have received funds, or only use script paths not covered yet.",
    };
  }

  // Index by r value and by (r, s) pair
  const byR = new Map<string, Sig[]>();
  const byRS = new Map<string, Sig[]>();

  for (const sig of sigs) {
    const rKey = sig.r.toLowerCase();
    const rsKey = `${sig.r.toLowerCase()}:${sig.s.toLowerCase()}`;
    if (!byR.has(rKey)) byR.set(rKey, []);
    byR.get(rKey)!.push(sig);
    if (!byRS.has(rsKey)) byRS.set(rsKey, []);
    byRS.get(rsKey)!.push(sig);
  }

  // ── 1. Identical (r, s) pairs ────────────────────────────────────────────
  // Same signature on two different tx hashes: should be impossible (message hashes differ).
  for (const [rsKey, group] of byRS) {
    const unique = [...new Set(group.map((s) => s.txHash))];
    if (unique.length < 2) continue;
    const [r, s] = rsKey.split(":");
    findings.push({
      severity: "CRITICAL",
      code: "SIG_REUSE",
      title: "Identical signature used on different transactions",
      detail:
        `The same (r, s) pair (r starts with ${r.slice(0, 8)}…) appears in ${unique.length} transactions with ` +
        `different hashes. This is cryptographically impossible under correct operation: it means the signing ` +
        `process produced the same nonce k and message hash z. The private key can be derived by anyone who ` +
        `observes these two transactions. Affected: ${unique.slice(0, 5).map(abbr).join(", ")}${unique.length > 5 ? ` and ${unique.length - 5} more` : ""}.`,
      txHashes: unique.slice(0, 20),
    });
  }

  // ── 2. Nonce reuse (repeated r, different s) ─────────────────────────────
  for (const [rKey, group] of byR) {
    // Same r with different s values → same k, different messages → private key derivable
    const uniqueTx = [...new Map(group.map((s) => [s.txHash, s]))];
    const distinctS = new Set(group.map((s) => s.s.toLowerCase()));
    if (uniqueTx.length < 2 || distinctS.size < 2) continue;
    const hashes = [...new Set(group.map((s) => s.txHash))];
    findings.push({
      severity: "CRITICAL",
      code: "NONCE_REUSE",
      title: "Nonce reuse detected (same r value, different s values)",
      detail:
        `The nonce r = ${rKey.slice(0, 16)}… appears in ${hashes.length} transactions with different s values. ` +
        `In ECDSA, the nonce k determines r = (k·G).x mod n. The same k with different transaction hashes ` +
        `produces different s but the same r. This reveals the private key through the formula ` +
        `k = (z₁ − z₂) / (s₁ − s₂) mod n, then key = (s·k − z) / r mod n. ` +
        `Affected: ${hashes.slice(0, 5).map(abbr).join(", ")}${hashes.length > 5 ? ` and ${hashes.length - 5} more` : ""}.`,
      txHashes: hashes.slice(0, 20),
    });
  }

  // ── 3. Weak / biased nonces ──────────────────────────────────────────────
  const weakR = sigs.filter((s) => toBigInt(s.r) < WEAK_THRESHOLD);
  if (weakR.length > 0) {
    const hashes = [...new Set(weakR.map((s) => s.txHash))];
    findings.push({
      severity: "HIGH",
      code: "WEAK_NONCE_SMALL_R",
      title: `Abnormally small r value${weakR.length > 1 ? "s" : ""} (possible weak nonce)`,
      detail:
        `${weakR.length} signature${weakR.length > 1 ? "s" : ""} have r < 2¹²⁸, which is about 2¹²⁸ times ` +
        `less likely than a random r. The nonce k maps to r via r = (k·G).x mod n. A small r suggests ` +
        `a small or biased k, which dramatically reduces the search space for a brute-force attack. ` +
        `Affected: ${hashes.slice(0, 5).map(abbr).join(", ")}${hashes.length > 5 ? ` and ${hashes.length - 5} more` : ""}.`,
      txHashes: hashes.slice(0, 20),
    });
  }

  const weakS = sigs.filter((s) => toBigInt(s.s) < WEAK_THRESHOLD);
  if (weakS.length > 0) {
    const hashes = [...new Set(weakS.map((s) => s.txHash))];
    findings.push({
      severity: "HIGH",
      code: "WEAK_NONCE_SMALL_S",
      title: `Abnormally small s value${weakS.length > 1 ? "s" : ""} (possible weak nonce)`,
      detail:
        `${weakS.length} signature${weakS.length > 1 ? "s" : ""} have s < 2¹²⁸. A small s, like a small r, ` +
        `can point to a biased k (since s = k⁻¹·(z + r·key) mod n, a small s with a typical z implies k ≈ s·(z + r·key)⁻¹ is also small). ` +
        `Affected: ${hashes.slice(0, 5).map(abbr).join(", ")}${hashes.length > 5 ? ` and ${hashes.length - 5} more` : ""}.`,
      txHashes: hashes.slice(0, 20),
    });
  }

  // ── 4. High-s values (Bitcoin / Litecoin) ───────────────────────────────
  if (network !== "ethereum") {
    const highS = sigs.filter((s) => toBigInt(s.s) > HALF_N);
    if (highS.length > 0) {
      const hashes = [...new Set(highS.map((s) => s.txHash))];
      findings.push({
        severity: "MEDIUM",
        code: "HIGH_S",
        title: `High-s signature${highS.length > 1 ? "s" : ""} (non-normalized)`,
        detail:
          `${highS.length} signature${highS.length > 1 ? "s" : ""} have s > n/2. BIP62 (enforced by consensus since 2016) ` +
          `requires s ≤ n/2 for all new Bitcoin transactions. A high-s value suggests the wallet software ` +
          `predates that rule, or did not follow it at the time. Signatures can be malleated to their ` +
          `low-s complement (s' = n − s) without breaking validity, which was a source of transaction ` +
          `malleability before SegWit. ` +
          `Affected: ${hashes.slice(0, 5).map(abbr).join(", ")}${hashes.length > 5 ? ` and ${hashes.length - 5} more` : ""}.`,
        txHashes: hashes.slice(0, 20),
      });
    }
  }

  // ── 5. Leading zero bytes in r ───────────────────────────────────────────
  const leadingZeroR = sigs.filter((s) => s.r.startsWith("0000"));
  if (leadingZeroR.length > 0) {
    const hashes = [...new Set(leadingZeroR.map((s) => s.txHash))];
    findings.push({
      severity: "MEDIUM",
      code: "LEADING_ZEROS_R",
      title: `r value${leadingZeroR.length > 1 ? "s" : ""} with two or more leading zero bytes`,
      detail:
        `${leadingZeroR.length} signature${leadingZeroR.length > 1 ? "s" : ""} have r starting with at least 0000… ` +
        `(probability by chance: about 1 in 65,000 per signature). Multiple occurrences in the same wallet ` +
        `may indicate a faulty random number generator that produces k values biased towards small numbers. ` +
        `Affected: ${hashes.slice(0, 5).map(abbr).join(", ")}${hashes.length > 5 ? ` and ${hashes.length - 5} more` : ""}.`,
      txHashes: hashes.slice(0, 20),
    });
  }

  // ── 6. r == s ────────────────────────────────────────────────────────────
  const rEqS = sigs.filter((s) => s.r.toLowerCase() === s.s.toLowerCase());
  if (rEqS.length > 0) {
    const hashes = [...new Set(rEqS.map((s) => s.txHash))];
    findings.push({
      severity: "LOW",
      code: "R_EQUALS_S",
      title: `Signature${rEqS.length > 1 ? "s" : ""} where r = s`,
      detail:
        `${rEqS.length} signature${rEqS.length > 1 ? "s" : ""} have r = s, which carries no extra entropy loss ` +
        `but is a statistical anomaly (probability by chance < 1 in 2¹²⁸). It may indicate a systematic ` +
        `flaw in the signing algorithm. Affected: ${hashes.slice(0, 5).map(abbr).join(", ")}.`,
      txHashes: hashes.slice(0, 20),
    });
  }

  // ── 7. Duplicate r values across inputs of one transaction (Bitcoin) ─────
  if (network !== "ethereum") {
    const byTx = new Map<string, Sig[]>();
    for (const s of sigs) {
      if (!byTx.has(s.txHash)) byTx.set(s.txHash, []);
      byTx.get(s.txHash)!.push(s);
    }
    const multiInputReuse: string[] = [];
    for (const [txHash, txSigs] of byTx) {
      if (txSigs.length < 2) continue;
      const rVals = txSigs.map((s) => s.r.toLowerCase());
      const dup = rVals.some((r, i) => rVals.indexOf(r) !== i);
      if (dup) multiInputReuse.push(txHash);
    }
    if (multiInputReuse.length > 0) {
      findings.push({
        severity: "CRITICAL",
        code: "INTRA_TX_NONCE_REUSE",
        title: `Nonce reuse across inputs of the same transaction`,
        detail:
          `${multiInputReuse.length} transaction${multiInputReuse.length > 1 ? "s" : ""} have two or more inputs ` +
          `that share the same r value. Each input is a separate ECDSA signature, so the same k was used ` +
          `for multiple signatures in one transaction. This directly exposes the private key. ` +
          `Affected: ${multiInputReuse.slice(0, 5).map(abbr).join(", ")}.`,
        txHashes: multiInputReuse.slice(0, 20),
      });
    }
  }

  // Sort by severity
  const ORDER: Record<string, number> = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3, INFO: 4 };
  findings.sort((a, b) => (ORDER[a.severity] ?? 9) - (ORDER[b.severity] ?? 9));

  const note = partial
    ? "Only the most recent transactions were read. The analysis covers what was available, not the full history."
    : undefined;

  return { txCount, sigCount: sigs.length, partial, findings, note };
}
