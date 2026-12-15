import { log } from "../server/log";
import { ProviderClient, ProviderUnavailable } from "../server/providers/client";
import { mergeFindings, type Finding } from "../server/intelligence/parse";
import { VULNERABILITY_SOURCES } from "../server/intelligence/sources";
import { ensureSources, noteSync, saveFindings, saveIncidents } from "../server/intelligence/store";
import { readers, readIncidents, type Clients } from "../server/intelligence/sync";
import { TextClient } from "../server/intelligence/text-client";
import { stop } from "./context";

type Result = Record<string, number | string>;
let clients: (Clients & { hibp: ProviderClient }) | undefined;
// Made once: each client keeps the pace and the pending usage of its service.
const open = () => (clients ??= { nvd: new ProviderClient("nvd"), github: new ProviderClient("github-advisories", { accept: "application/vnd.github+json" }), bitcoinCore: new TextClient("bitcoincore-site"), hibp: new ProviderClient("hibp") });
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Each source fails on its own. Whatever was read is stored; the rest waits for the next run. */
export async function vulnerabilityStep(): Promise<Result> {
  const ids = await ensureSources();
  const found: Finding[] = [];
  const down: string[] = [];
  const result: Result = {};
  for (const key of VULNERABILITY_SOURCES) {
    if (stop.requested) return { ...result, stopped: "shutting down" };
    try {
      const r = await readers[key](open(), () => stop.requested);
      found.push(...r.items);
      result[key] = `${r.items.length} of ${r.received}`;
      await noteSync(key, r.warning ?? null, true);
    } catch (e) {
      if (stop.requested) return { ...result, stopped: "shutting down" };
      down.push(key);
      result[key] = "not read";
      await noteSync(key, message(e), false);
      log.warn({ source: key, error: message(e) }, "intelligence source could not be read");
    }
  }
  if (!found.length) throw new ProviderUnavailable(`No vulnerability source could be read (${down.join(", ")})`);
  return { ...result, ...(await saveFindings(mergeFindings(found), ids, down)) };
}

export async function exposureStep(): Promise<Result> {
  const ids = await ensureSources();
  try {
    const { items, received } = await readIncidents(open().hibp);
    const saved = await saveIncidents(items, ids.get("hibp")!);
    await noteSync("hibp", null, true);
    return { hibp: `${items.length} of ${received}`, ...saved };
  } catch (e) {
    await noteSync("hibp", message(e), false);
    throw e;
  }
}
