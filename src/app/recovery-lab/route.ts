import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { currentUser } from "@/server/auth";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The Recovery Lab document. "sandbox" without allow-same-origin gives it an origin of its own: no cookies, no storage, no reach to the application. */
export async function GET(req: Request) {
  if (!(await currentUser())) return new Response("Sign in first.", { status: 401, headers: { "Cache-Control": "no-store" } });
  const html = await readFile(join(process.cwd(), "src/recovery/dist/recovery-lab.html")).catch(() => null);
  // The page carries its own policy, with the hashes of its script and style. Headers add what a <meta> cannot say.
  const csp = html && /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html.toString("utf8"))?.[1];
  if (!html || !csp) return new Response("The Recovery Lab has not been built: npx tsx scripts/build-recovery.ts", { status: 503, headers: { "Cache-Control": "no-store" } });
  const headers: Record<string, string> = {
    "Content-Type": "text/html; charset=utf-8",
    "Content-Security-Policy": `${csp}; frame-ancestors 'none'; sandbox allow-scripts allow-downloads`,
    "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff", "Cross-Origin-Opener-Policy": "same-origin",
  };
  if (new URL(req.url).searchParams.get("download") === "1") headers["Content-Disposition"] = 'attachment; filename="recovery-lab.html"';
  return new Response(new Uint8Array(html), { headers });
}
