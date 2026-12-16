/**
 * Fetch raw ECDSA signatures from public blockchain explorers.
 *
 * Only outgoing transactions are relevant: an incoming tx was signed by the sender,
 * not by the wallet being analysed.
 *
 * Sources used:
 *  - Ethereum: Blockscout v2 (tx list) + a public ETH RPC (raw r/s/v)
 *  - Bitcoin:  mempool.space Esplora API (tx list with witness data)
 *  - Litecoin: litecoinspace.org Esplora API
 */
import type { Sig } from "./types";

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Simple paced fetch: waits at least `minMs` between calls to the same base URL. */
class PacedFetcher {
  private next = 0;
  constructor(private readonly minMs: number) {}
  async get<T>(url: string): Promise<T> {
    const wait = this.next - Date.now();
    if (wait > 0) await sleep(wait);
    this.next = Date.now() + this.minMs;
    const r = await fetch(url, { headers: { "user-agent": "dormantwallet/0.4 (+https://github.com/RIV13R4/dormantwallet)" } });
    if (!r.ok) throw new Error(`${r.status} ${r.statusText} from ${url}`);
    return r.json() as Promise<T>;
  }
  async post<T>(url: string, body: unknown): Promise<T> {
    const wait = this.next - Date.now();
    if (wait > 0) await sleep(wait);
    this.next = Date.now() + this.minMs;
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json", "user-agent": "dormantwallet/0.4 (+https://github.com/RIV13R4/dormantwallet)" }, body: JSON.stringify(body) });
    if (!r.ok) throw new Error(`${r.status} ${r.statusText} from ${url}`);
    return r.json() as Promise<T>;
  }
}

/** Parse a DER-encoded ECDSA signature (with or without sighash byte at the end). */
export function parseDer(hex: string): { r: string; s: string } | null {
  try {
    const buf = Buffer.from(hex.replace(/^0x/, ""), "hex");
    if (buf.length < 8) return null;
    if (buf[0] !== 0x30) return null;
    // Skip 0x30 and total-length byte
    let off = 2;
    if (buf[off] !== 0x02) return null;
    const rlen = buf[off + 1];
    if (rlen < 1 || rlen > 33) return null;
    // DER uses a leading 0x00 when the high bit is set (to signal positive). Strip it, pad to 32 bytes.
    const rBytes = buf.slice(off + 2, off + 2 + rlen);
    off += 2 + rlen;
    if (buf[off] !== 0x02) return null;
    const slen = buf[off + 1];
    if (slen < 1 || slen > 33) return null;
    const sBytes = buf.slice(off + 2, off + 2 + slen);
    const toHex32 = (b: Buffer) => {
      const h = b.toString("hex").replace(/^00/, "");
      return h.padStart(64, "0").slice(-64);
    };
    return { r: toHex32(rBytes), s: toHex32(sBytes) };
  } catch {
    return null;
  }
}

// ─── Bitcoin / Litecoin (Esplora) ────────────────────────────────────────────

type EsploraOutput = { scriptpubkey_address?: string; scriptpubkey_type?: string; scriptpubkey?: string; value: number };
type EsploraVin = { prevout: EsploraOutput | null; scriptsig?: { hex?: string }; witness?: string[] };
type EsploraTxMin = { txid: string; status: { block_time?: number }; vin: EsploraVin[]; vout: EsploraOutput[] };

function sigFromVin(vin: EsploraVin, txid: string, idx: number, time?: number): Sig | null {
  // Segwit: witness[0] is <sig+sighash>, witness[1] is <pubkey>
  if (vin.witness && vin.witness.length >= 1) {
    const sigHex = vin.witness[0];
    if (!sigHex) return null;
    const parsed = parseDer(sigHex);
    if (!parsed) return null;
    return { txHash: txid, inputIndex: idx, txTime: time, ...parsed };
  }
  // Legacy P2PKH: OP_DATA <sig+sighash> OP_DATA <pubkey>
  const hex = vin.scriptsig?.hex;
  if (!hex || hex.length < 10) return null;
  // The first byte is the length of the signature element
  const sigLen = parseInt(hex.slice(0, 2), 16);
  if (!sigLen || sigLen * 2 + 2 > hex.length) return null;
  const sigHex = hex.slice(2, 2 + sigLen * 2);
  const parsed = parseDer(sigHex);
  if (!parsed) return null;
  return { txHash: txid, inputIndex: idx, txTime: time, ...parsed };
}

export async function fetchUtxoSigs(
  address: string, esploraBase: string,
  signal?: AbortSignal,
): Promise<{ sigs: Sig[]; txCount: number; partial: boolean }> {
  const f = new PacedFetcher(400);
  const sigs: Sig[] = [];
  let txCount = 0;
  let partial = false;
  let lastTxid: string | undefined;
  const MAX_PAGES = 20; // 25 tx/page → 500 txs max

  for (let page = 0; page < MAX_PAGES; page++) {
    if (signal?.aborted) break;
    const url = lastTxid
      ? `${esploraBase}/address/${address}/txs/chain/${lastTxid}`
      : `${esploraBase}/address/${address}/txs`;
    const txs = await f.get<EsploraTxMin[]>(url);
    if (!Array.isArray(txs) || txs.length === 0) break;
    txCount += txs.length;

    for (const tx of txs) {
      const time = tx.status.block_time ? tx.status.block_time * 1000 : undefined;
      for (let i = 0; i < tx.vin.length; i++) {
        const vin = tx.vin[i];
        // Only inputs where this address is the sender
        if (vin.prevout?.scriptpubkey_address !== address) continue;
        const sig = sigFromVin(vin, tx.txid, i, time);
        if (sig) sigs.push(sig);
      }
    }

    if (txs.length < 25) break;
    if (page === MAX_PAGES - 1) partial = true;
    lastTxid = txs[txs.length - 1].txid;
  }

  return { sigs, txCount, partial };
}

// ─── Ethereum ────────────────────────────────────────────────────────────────

type BlockscoutTxItem = { hash: string; timestamp: string };
type BlockscoutTxList = { items?: BlockscoutTxItem[]; next_page_params?: Record<string, unknown> | null };
type EthRpcTx = { r?: string; s?: string; v?: string } | null;

const BS_BASE = "https://eth.blockscout.com/api/v2";
// Use Blast as the archive RPC; fall back to PublicNode.
const ETH_RPC_URLS = [
  "https://eth-mainnet.public.blastapi.io",
  "https://ethereum-rpc.publicnode.com",
];

export async function fetchEthSigs(
  address: string,
  signal?: AbortSignal,
): Promise<{ sigs: Sig[]; txCount: number; partial: boolean }> {
  const bsFetcher = new PacedFetcher(900); // Blockscout public: gentle pace
  const rpcFetcher = new PacedFetcher(250); // ETH RPC: faster
  const sigs: Sig[] = [];
  let txCount = 0;
  let partial = false;
  let next: Record<string, unknown> | null = {};
  const MAX_PAGES = 20; // 50 tx/page → 1000 txs max
  let page = 0;
  let rpcIndex = 0;

  while (next !== null && page < MAX_PAGES) {
    if (signal?.aborted) break;
    const params: string = next ? Object.entries(next).filter(([, v]) => v !== null).map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join("&") : "";
    const url: string = `${BS_BASE}/addresses/${encodeURIComponent(address)}/transactions?filter=from&limit=50${params ? `&${params}` : ""}`;
    const data: BlockscoutTxList = await bsFetcher.get<BlockscoutTxList>(url);
    if (!Array.isArray(data.items) || data.items.length === 0) break;
    txCount += data.items.length;
    page++;

    for (const item of data.items) {
      if (signal?.aborted) break;
      // Try each RPC in round-robin; skip if none answers
      let rpcTx: EthRpcTx = null;
      for (let attempt = 0; attempt < ETH_RPC_URLS.length; attempt++) {
        try {
          const rpcUrl = ETH_RPC_URLS[(rpcIndex + attempt) % ETH_RPC_URLS.length];
          const res = await rpcFetcher.post<{ result: EthRpcTx }>(rpcUrl, { jsonrpc: "2.0", id: 1, method: "eth_getTransactionByHash", params: [item.hash] });
          rpcTx = res.result;
          rpcIndex = (rpcIndex + attempt) % ETH_RPC_URLS.length;
          break;
        } catch { /* try next */ }
      }
      if (!rpcTx?.r || !rpcTx.s) continue;
      const r = rpcTx.r.replace(/^0x/, "").padStart(64, "0");
      const s = rpcTx.s.replace(/^0x/, "").padStart(64, "0");
      if (r === "0".repeat(64) || s === "0".repeat(64)) continue; // skip zero values (e.g. deposit txs on some L2s)
      const v = rpcTx.v ? parseInt(rpcTx.v, 16) : undefined;
      const txTime = new Date(item.timestamp).getTime();
      sigs.push({ txHash: item.hash, txTime, r, s, v });
    }

    next = data.next_page_params ?? null;
    if (page === MAX_PAGES && next !== null) partial = true;
  }

  return { sigs, txCount, partial };
}
