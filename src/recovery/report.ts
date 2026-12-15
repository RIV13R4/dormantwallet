import { GUIDES, SCAMS } from "./guides";
import type { Found } from "./identify";

/** Everything a report can hold. There is no field for a phrase, a password, a file name or a piece of the file, on purpose. */
export type ReportData = {
  at: Date;
  file?: { found: Found; size: number; sha256: string };
  phrase?: { valid: boolean; words: number };
  address?: { address: string; path: string | null; tried: number };
  password?: { right: boolean };
};

export function verdict(d: ReportData): string {
  if (d.address?.path) return "Good: the phrase gives the address. Restore it in a wallet that uses the path shown.";
  const f = d.file?.found;
  if (f?.checks.some((c) => c.state === "bad")) return "Uncertain: the file shows damage. Look for another copy before anything else.";
  if (d.password?.right) return "Good: the file is sound and the password is right. It can be restored in official software.";
  if (d.password) return "Blocked for now: the password tried is not the one of the file.";
  if (d.address) return "Not confirmed: the phrase is valid but did not give that address on the paths tried.";
  if (d.phrase) return d.phrase.valid ? "Possible: the phrase is valid. Compare it with an address of yours to confirm." : "Not yet: what was typed is not a valid BIP39 phrase.";
  if (f && f.id !== "unknown") return f.encrypted.startsWith("Yes") ? "Possible if you have the password or device that opens it: the file was recognised and shows no damage in the checks made." : "Possible: the file was recognised and shows no damage in the checks made.";
  return f ? "Unknown: the format was not recognised." : "Nothing to assess yet.";
}

export function report(d: ReportData): string {
  const out = ["DORMANTWALLET - RECOVERY LAB", "Feasibility report", `Date: ${d.at.toISOString()}`, "", "Made on the owner's computer. It contains no phrases, passwords, keys or file contents.", "", "ASSESSMENT", verdict(d)];
  if (d.file) {
    const { found: f, size, sha256 } = d.file;
    out.push("", "FILE", `Format: ${f.name}`, `Software: ${f.software}`, `Encrypted: ${f.encrypted}`, `Contains: ${f.contains}`, `Size: ${size} bytes`, `SHA-256: ${sha256}`, "", "CHECKS", ...f.checks.map((c) => `[${{ ok: "OK", warn: "NOTE", bad: "PROBLEM", info: "INFO" }[c.state]}] ${c.text}`));
  }
  if (d.phrase) out.push("", "PHRASE", d.phrase.valid ? `Valid BIP39 phrase of ${d.phrase.words} words.` : "What was typed is not a valid BIP39 phrase.");
  if (d.address) out.push("", "ADDRESS", d.address.address, d.address.path ? `Found at ${d.address.path}.` : `Not among the ${d.address.tried} addresses tried. It can still belong to another account, path or passphrase.`);
  if (d.password) out.push("", "PASSWORD OF THE KEYSTORE", d.password.right ? "Right: it matches the check value of the file." : "The last one tried is wrong.");
  const id = d.file?.found.id ?? (d.phrase ? "bip39" : null);
  if (id) out.push("", "NEXT STEPS", ...GUIDES[id].steps.map((s, i) => `${i + 1}. ${s}`), ...GUIDES[id].sites.map((s) => `   ${s}`));
  out.push("", "CARE", ...SCAMS.map((s) => `- ${s}`), "", "These are checks of format. They do not prove that the wallet holds funds or who owns them.");
  return `${out.join("\n")}\n`;
}
