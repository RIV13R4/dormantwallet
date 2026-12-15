import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { PageHead, Panel } from "@/components/ui";
export const metadata = { title: "Recovery Lab" };
export const dynamic = "force-dynamic";

const STEPS = [
  "Download the file and compare its SHA-256 with the one below. On Windows: certutil -hashfile recovery-lab.html SHA256. On Linux: sha256sum recovery-lab.html. On macOS: shasum -a 256 recovery-lab.html.",
  "Copy it, with a copy of your backup, to a computer you trust. Better one that can stay without network.",
  "Disconnect the network: cable, Wi-Fi and Bluetooth.",
  "Open the file in a browser window without extensions. It works from disk and needs nothing else.",
  "When you finish, press Clear everything, close the browser and restart the computer before connecting it again.",
];
const DOES = ["Names the format of a backup by its content, and checks its structure and whether it is cut.", "Checks a BIP39 phrase, and says whether it gives one address that you type.", "Checks one password at a time against an Ethereum keystore.", "Explains how to restore each format in its official software.", "Writes a report without phrases, passwords or keys."];
const NEVER = ["Send, store or log a phrase, key, password or file. It is a separate document whose own policy forbids every connection.", "Suggest missing words, try variations, or use lists of phrases, passwords or addresses.", "Compare anything with the wallets indexed by this application.", "Work with wallets that belong to someone else."];

export default async function Page() {
  const file = await readFile(join(process.cwd(), "src/recovery/dist/recovery-lab.html")).catch(() => null);
  const list = (items: string[]) => <ul className="list-disc space-y-1.5 pl-5 text-soft">{items.map((x) => <li key={x}>{x}</li>)}</ul>;
  return (
    <>
      <PageHead title="Recovery Lab" text="Help to restore your own wallet from your own backup. It runs entirely on your computer.">
        {file && <><a className="btn btn-main" href="/recovery-lab?download=1" download="recovery-lab.html">Download to use offline</a><a className="btn" href="/recovery-lab" target="_blank" rel="noopener noreferrer">Open here</a></>}
      </PageHead>
      {!file && <p className="panel mb-4 border-[#5a4713] px-4 py-3 text-[#f3cf7a]">The Recovery Lab file has not been built on this server. Run: npx tsx scripts/build-recovery.ts</p>}
      <div className="space-y-4">
        <Panel title="Recommended: use it disconnected">
          <ol className="list-decimal space-y-1.5 pl-5 text-soft">{STEPS.map((x) => <li key={x} className="break-words">{x}</li>)}</ol>
          {file && <dl className="mt-4"><dt className="text-xs text-mute">SHA-256 of recovery-lab.html, {file.length.toLocaleString("en-GB")} bytes</dt><dd className="mt-0.5 font-mono text-[13px] break-all select-all">{createHash("sha256").update(file).digest("hex")}</dd></dl>}
          <p className="mt-3 text-soft">Opening it here shows the same document, and it cannot reach this application or the network either. But a connected computer is always more exposed. Never type a phrase on a computer that you do not trust.</p>
        </Panel>
        <div className="grid gap-4 md:grid-cols-2">
          <Panel title="What it does">{list(DOES)}</Panel>
          <Panel title="What it never does">{list(NEVER)}</Panel>
        </div>
      </div>
    </>
  );
}
