import { checkPhrase, cleanPhrase, compare, PER_PATH, readAddress } from "./derive";
import { GUIDES, SCAMS } from "./guides";
import { fileHash, identify, type Check, type FormatId } from "./identify";
import { checkPassword, keystoreProblem, waitAfter } from "./keystore";
import { report, type ReportData } from "./report";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
/** Text only: nothing from a file is ever read as HTML. */
function el(tag: string, text = "", cls = "", ...kids: Node[]) {
  const e = document.createElement(tag);
  if (text) e.textContent = text;
  if (cls) e.className = cls;
  e.append(...kids);
  return e;
}
const MARK: Record<Check["state"], [string, string]> = { ok: ["ok", "OK. "], warn: ["warned", "Note. "], bad: ["bad", "Problem. "], info: ["", ""] };
const message = (c: Check) => el("p", MARK[c.state][1] + c.text, `msg ${MARK[c.state][0]}`);
const say = (out: HTMLElement, state: Check["state"], text: string) => out.replaceChildren(message({ state, text }));
const pause = () => new Promise((r) => setTimeout(r, 30));

const MAX = 512 * 2 ** 20;
let facts: Omit<ReportData, "at"> = {};
let keystore: unknown = null;
// The count of wrong passwords survives a change of file: opening the file again does not shorten the wait.
let wrong = 0, timer: ReturnType<typeof setInterval> | undefined;
// Whatever is still running when its section is cleared or used again must not write its result afterwards.
const turn = { file: 0, phrase: 0, key: 0 };
// One password at a time, also when the page is cleared in the middle.
let checking = false;

const LABEL: [FormatId, string][] = [
  ["core-bdb", "wallet.dat, older (Berkeley DB)"], ["core-sqlite", "wallet.dat, newer (SQLite)"], ["core-dumpwallet", "Bitcoin Core dumpwallet text"], ["core-tool-dump", "Bitcoin Core wallet tool dump"], ["descriptors", "Output descriptors"],
  ["electrum", "Electrum, readable file"], ["electrum-encrypted", "Electrum, encrypted file"], ["ethereum", "Ethereum keystore"], ["blockchain", "Blockchain.com wallet.aes.json"], ["bitcoinj", "bitcoinj and MultiBit"], ["armory", "Armory"],
  ["bip39", "BIP39 recovery phrase"], ["bip38", "BIP38 encrypted key"], ["wif", "Private key (WIF)"], ["zip", "ZIP archive"], ["7z", "7z archive"], ["unknown", "Not recognised"],
];
function showGuide(id: FormatId) {
  $<HTMLSelectElement>("guide").value = id;
  const g = GUIDES[id];
  $("guide-out").replaceChildren(el("h3", "Steps"), el("ol", "", "", ...g.steps.map((s) => el("li", s))));
  if (g.sites.length) $("guide-out").append(el("h3", "Official sites and sources, to copy"), el("ul", "", "", ...g.sites.map((s) => el("li", "", "", el("code", s)))));
}
const refresh = () => { $("preview").textContent = report({ at: new Date(), ...facts }); };

function clearAll() {
  turn.file++; turn.phrase++; turn.key++;
  facts = {}; keystore = null;
  for (const i of document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea")) { if (i.type === "checkbox") (i as HTMLInputElement).checked = false; else i.value = ""; }
  for (const id of ["file-out", "key-out", "phrase-out", "preview"]) $(id).replaceChildren();
  $("keystore").hidden = true;
  $("lab").hidden = true;
  $<HTMLButtonElement>("phrase-go").disabled = false;
  if (!timer && !checking) $<HTMLButtonElement>("key-go").disabled = false;
  showGuide("unknown");
}

async function openFile(file: File) {
  const mine = ++turn.file, out = $("file-out");
  turn.key++;
  delete facts.file; delete facts.password; keystore = null; $("keystore").hidden = true; $("key-out").replaceChildren();
  if (file.size > MAX) return say(out, "bad", "The file is larger than 512 MB. It is probably not a wallet backup.");
  say(out, "info", "Reading...");
  await pause();
  let b: Uint8Array;
  try { b = new Uint8Array(await file.arrayBuffer()); } catch { if (mine === turn.file) say(out, "bad", "The browser could not read the file."); return; }
  if (mine !== turn.file) { b.fill(0); return; }
  const found = identify(b), sha256 = fileHash(b);
  if (found.id === "ethereum") { try { const j = JSON.parse(new TextDecoder().decode(b)); if (!keystoreProblem(j)) keystore = j; else found.checks.push({ state: "info", text: `The password cannot be checked here. ${keystoreProblem(j)}` }); } catch { /* already reported as broken */ } }
  facts.file = { found, size: b.length, sha256 };
  b.fill(0);
  const list = el("dl");
  for (const [k, v] of [["Format", found.name], ["Software", found.software], ["Encrypted", found.encrypted], ["Contains", found.contains], ["Size", `${file.size} bytes`], ["SHA-256", sha256]]) list.append(el("dt", k), el("dd", v));
  out.replaceChildren(list, el("div", "", "checks", ...found.checks.map(message)));
  $("keystore").hidden = !keystore;
  showGuide(found.id); refresh();
}

async function checkOnePhrase() {
  const mine = ++turn.phrase, out = $("phrase-out"), go = $<HTMLButtonElement>("phrase-go");
  const phrase = $<HTMLTextAreaElement>("phrase").value, passphrase = $<HTMLInputElement>("passphrase").value, address = $<HTMLInputElement>("address").value.trim();
  const p = checkPhrase(phrase);
  facts.phrase = { valid: p.ok, words: cleanPhrase(phrase).length }; delete facts.address;
  say(out, p.ok ? "ok" : "bad", p.message);
  if (!facts.file) showGuide("bip39");
  refresh();
  if (!p.ok || !address) return;
  const target = readAddress(address);
  if ("error" in target) return out.append(message({ state: "bad", text: target.error }));
  go.disabled = true;
  const busy = el("p", "Deriving addresses...", "msg");
  out.append(busy);
  await pause();
  const r = compare(phrase, passphrase, target);
  busy.remove(); go.disabled = false;
  if (mine !== turn.phrase) return;
  facts.address = { address, path: r.match?.path ?? null, tried: r.tried.length };
  out.append(message(r.match ? { state: "ok", text: `The phrase gives this address. ${r.match.coin}, path ${r.match.path}, index ${r.match.index}.` } : { state: "warn", text: `The address is not among the first ${PER_PATH} of each path tried (${r.tried.length} addresses). It may belong to another account or path, use a passphrase, or come from another phrase.` }));
  const rows = r.tried.map((d) => el("tr", "", "", el("td", d.path), el("td", d.address)));
  out.append(el("details", "", "", el("summary", "Public addresses derived"), el("div", "", "scroll", el("table", "", "", el("thead", "", "", el("tr", "", "", el("th", "Path"), el("th", "Address"))), el("tbody", "", "", ...rows)))));
  refresh();
}

function startWait(seconds: number) {
  const go = $<HTMLButtonElement>("key-go"), until = Date.now() + seconds * 1000;
  const tick = () => {
    const left = Math.ceil((until - Date.now()) / 1000);
    go.disabled = left > 0;
    go.textContent = left > 0 ? `Wait ${left} s` : "Check this password";
    if (left <= 0) { clearInterval(timer); timer = undefined; }
  };
  timer = setInterval(tick, 250);
  tick();
}
async function checkOnePassword() {
  const go = $<HTMLButtonElement>("key-go"), input = $<HTMLInputElement>("password"), out = $("key-out");
  if (go.disabled || checking || timer || !keystore) return;
  if (!input.value) return say(out, "bad", "Type the password.");
  const mine = ++turn.key, password = input.value;
  input.value = ""; go.disabled = checking = true;
  say(out, "info", "Checking. It can take up to a minute.");
  await pause();
  let right = false;
  try { right = await checkPassword(keystore, password); } catch { if (mine === turn.key) say(out, "bad", "The check could not be completed. The browser may be short of memory."); go.disabled = false; return; } finally { checking = false; }
  if (right) { wrong = 0; go.disabled = false; } else startWait(waitAfter(++wrong));
  if (mine !== turn.key) return;
  facts.password = { right };
  say(out, right ? "ok" : "bad", right ? "The password is right. The key was not decrypted: open the file in official software." : "That is not the password of this file. Capital letters and spaces count.");
  refresh();
}

function save() {
  const url = URL.createObjectURL(new Blob([$("preview").textContent ?? ""], { type: "text/plain" }));
  const a = el("a") as HTMLAnchorElement;
  a.href = url; a.download = "recovery-report.txt"; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const net = () => { $("net").textContent = navigator.onLine ? "This computer seems to be connected to a network. Disconnect it before going on." : "This computer is not connected to a network. Good."; };
$("guide").append(...LABEL.map(([v, t]) => { const o = el("option", t) as HTMLOptionElement; o.value = v; return o; }));
$("scams").append(...SCAMS.map((s) => el("li", s)));
$("accept").addEventListener("change", (e) => { const on = (e.target as HTMLInputElement).checked; if (on) { $("lab").hidden = false; refresh(); } else clearAll(); });
$("clear").addEventListener("click", () => { clearAll(); $("accept").focus(); });
$("file").addEventListener("change", (e) => { const f = (e.target as HTMLInputElement).files?.[0]; if (f) void openFile(f); });
$("guide").addEventListener("change", (e) => showGuide((e.target as HTMLSelectElement).value as FormatId));
// No <form>: the sandbox does not allow them, and the submit event would never arrive.
for (const [box, button, run] of [["phrase-form", "phrase-go", checkOnePhrase], ["key-form", "key-go", checkOnePassword]] as const) {
  $(button).addEventListener("click", () => void run());
  $(box).addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT" && !$<HTMLButtonElement>(button).disabled) void run(); });
}
$("save").addEventListener("click", save);
addEventListener("online", net); addEventListener("offline", net);
// A page kept in memory for the back button must come back empty.
addEventListener("pagehide", clearAll); addEventListener("pageshow", clearAll);
net(); clearAll();
