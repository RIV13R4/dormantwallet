/** Builds the Recovery Lab: one HTML file with everything inside, able to run from disk without network.
 *  npx tsx scripts/build-recovery.ts */
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { PER_PATH } from "../src/recovery/derive";

const at = (path: string) => fileURLToPath(new URL(`../src/recovery/${path}`, import.meta.url));
// Same bytes, and so the same published hash, from a Windows or a Linux copy.
const read = async (path: string) => (await readFile(at(path), "utf8")).replace(/\r\n/g, "\n");
const source = (text: string) => `'sha256-${createHash("sha256").update(text).digest("base64")}'`;

export async function buildLab() {
  const [page, css] = await Promise.all([read("lab.html"), read("lab.css")]);
  const out = await build({ entryPoints: [at("ui.ts")], absWorkingDir: at("../.."), bundle: true, write: false, format: "iife", platform: "browser", target: "es2021", minify: true, legalComments: "none", drop: ["console", "debugger"], logLevel: "warning" });
  const script = out.outputFiles[0].text.trim(), style = css.trim();
  if (/<\/script|<!--/i.test(script) || /<\/style/i.test(style)) throw new Error("The bundle would break out of its tag");
  const csp = ["default-src 'none'", `script-src ${source(script)}`, `style-src ${source(style)}`, "img-src data:", "connect-src 'none'", "form-action 'none'", "base-uri 'none'"].join("; ");
  const parts: Record<string, string> = { CSP: csp, STYLE: style, SCRIPT: script, PER_PATH: String(PER_PATH) };
  const html = page.replace(/%(CSP|STYLE|SCRIPT|PER_PATH)%/g, (_, k: string) => parts[k]);
  return { html, script, style, csp, sha256: createHash("sha256").update(html).digest("hex") };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { html, sha256 } = await buildLab();
  await mkdir(at("dist"), { recursive: true });
  await writeFile(at("dist/recovery-lab.html"), html);
  console.log(`recovery-lab.html: ${Buffer.byteLength(html)} bytes, SHA-256 ${sha256}`);
}
