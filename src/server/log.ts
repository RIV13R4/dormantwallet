import pino from "pino";

export type LogLine = { at: number; level: "warn" | "error" | "fatal"; message: string; detail: string };
let keep: ((line: LogLine) => void) | undefined;
/** The worker process keeps its last warnings for the interface. Nothing is kept unless this is called. */
export const captureWarnings = (fn: (line: LogLine) => void) => { keep = fn; };

const SECRETS = ["DATABASE_URL", "TEST_DATABASE_URL", "REDIS_URL"];
/** Own endpoints often carry their key in the address, so only the host of any address is kept. */
export function withoutSecrets(text: string, env: Record<string, string | undefined> = process.env) {
  let out = text;
  for (const [name, value] of Object.entries(env)) if (value && value.length >= 8 && (SECRETS.includes(name) || /KEY|TOKEN|SECRET|PASSWORD|RPC_URL/.test(name))) {
    out = out.replaceAll(value, "[hidden]");
    // A source may repeat only the key of its address ("invalid key abc..."), without the address.
    const tail = /^[a-z][a-z0-9+.-]*:\/\/(?:([^@/]*)@)?[^/?#]*(.*)$/i.exec(value);
    for (const part of tail ? [...(tail[1] ?? "").split(":").slice(1), ...tail[2].split(/[/?&=#]/)] : []) if (part.length >= 16 || (part.length >= 8 && tail![1]?.endsWith(part))) out = out.replaceAll(part, "[hidden]");
  }
  return out
    .replace(/\b([a-z][a-z0-9+.-]*:\/\/)(?:[^\s"'/@]*@)?([^\s"'/?#]+)[^\s"']*/gi, "$1$2")
    .replace(/\b(bearer\s+|(?:api[-_ ]?key|token|secret|password)["']?\s*[=:]\s*["']?)[^\s"',;&]+/gi, "$1[hidden]");
}

const LEVEL: Record<number, LogLine["level"]> = { 40: "warn", 50: "error", 60: "fatal" };
export function toLogLine(json: string, env?: Record<string, string | undefined>): LogLine | null {
  try {
    const { level, time, msg, err, ...rest } = JSON.parse(json) as Record<string, unknown> & { err?: { message?: string } };
    const detail = Object.entries({ ...rest, ...(err && { error: err.message ?? "unknown" }) }).map(([k, v]) => `${k}: ${typeof v === "string" ? v : JSON.stringify(v)}`).join(" · ");
    // Cut after hiding: half a key would not be recognised.
    return { at: Number(time), level: LEVEL[level as number] ?? "warn", message: withoutSecrets(String(msg ?? ""), env).slice(0, 200), detail: withoutSecrets(detail, env).slice(0, 800) };
  } catch { return null; }
}

export const log = pino(
  { level: process.env.LOG_LEVEL || "info", base: undefined, redact: ["password", "*.password", "token", "*.token"] },
  pino.multistream([
    { level: "trace", stream: pino.destination(1) },
    { level: "warn", stream: { write: (json: string) => { const line = keep && toLogLine(json); if (line) keep!(line); } } },
  ]),
);
