import { NETWORKS } from "@/networks";

/** Display only. Amounts arrive as text and are never used for calculations after this point. */
const compact = new Intl.NumberFormat("en-GB", { notation: "compact", maximumFractionDigits: 1 });
const whole = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 });
export const int = (n: number | null | undefined) => (n === null || n === undefined ? "–" : whole.format(n));
export const short = (n: number) => (n < 10_000 ? whole.format(n) : compact.format(n));
/** The minimum is written out: without it some versions of Node give "€30.0m" and browsers "€30m", and the page does not match what the server sent. */
export const money = (v: string | null | undefined, currency: "EUR" | "USD" = "EUR", brief = false) =>
  v === null || v === undefined ? "–" : new Intl.NumberFormat("en-GB", { style: "currency", currency, ...(brief && Number(v) >= 10_000 ? { notation: "compact", minimumFractionDigits: 0, maximumFractionDigits: 1 } : { maximumFractionDigits: Number(v) >= 1000 ? 0 : 2 }) }).format(Number(v));
export const day = (v: string | Date | null | undefined) => (v ? new Date(v).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }) : "–");
export const stamp = (v: string | Date | null | undefined) => (v ? `${new Date(v).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC" })} UTC` : "–");
export const ago = (v: string | Date | null | undefined, now = Date.now()) => {
  if (!v) return "–";
  const s = Math.max(0, (now - new Date(v).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 86_400 * 60) return `${Math.floor(s / 86_400)} d ago`;
  const y = s / (86_400 * 365.25);
  return y < 1 ? `${Math.floor(s / (86_400 * 30.4))} months ago` : `${y.toFixed(1)} years ago`;
};
export const clip = (a: string, head = 10, tail = 6) => (a.length > head + tail + 3 ? `${a.slice(0, head)}…${a.slice(-tail)}` : a);

export const CLASS_NAME: Record<string, string> = { UNASSESSED: "Not assessed", ACTIVE: "Active", DORMANT: "Dormant", LONG_DORMANT: "Long dormant", DEEP_DORMANT: "Deep dormant", ANCIENT: "Ancient" };
export const EXPLORER: Record<string, { tx: string; address: string }> = Object.fromEntries(NETWORKS.map((n) => [n.key, n.explorer]));
