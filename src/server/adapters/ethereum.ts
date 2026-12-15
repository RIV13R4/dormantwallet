import type { HttpClient } from "../providers/client";
import { normalizeEvm } from "../domain/address";
import type { BalanceReading, ChainAdapter, HistoryReading, Movement, ScannedBlock, TokenReading } from "./types";

type RpcTx = { hash: string; from: string; to: string | null; value: string };
type RpcBlock = { number: string; hash: string; timestamp: string; miner: string; transactions: RpcTx[]; withdrawals?: { address: string }[] };
type ScanTx = { hash: string; transactionHash?: string; blockNumber: string; timeStamp: string; from: string; to: string; value: string; isError: string; gasUsed?: string; gasPrice?: string };
type TokenRow = { value: string; token: { address_hash: string; symbol: string | null; name: string | null; decimals: string | null; type: string; exchange_rate: string | null; circulating_market_cap: string | null; reputation?: string } };
type Call = { method: string; params: unknown[] };
type Target = { client: HttpClient; url: string };

const PAGE = 100;
/** Tokens below this market cap are ignored: airdropped spam tokens carry invented prices. */
const MIN_TOKEN_CAP_USD = 5_000_000;
const hex = (n: number) => `0x${n.toString(16)}`;
const date = (s: string) => new Date(Number(s) * 1000);

export class EthereumAdapter implements ChainAdapter {
  readonly key = "ethereum";
  readonly confirmations = 12;
  readonly blockBatch = 10;
  readonly balanceBatch = 50;
  readonly firstStep = 16_384;
  readonly blocksPerYear = 2_628_000;

  constructor(private readonly rpc: Target, private readonly archive: Target, private readonly scout: Target) {}

  normalize(address: string) { return normalizeEvm(address); }

  private async call(target: Target, calls: Call[]): Promise<unknown[]> {
    const r = await target.client.post<{ id: number; result?: unknown; error?: { message: string } }[]>(target.url, calls.map((c, id) => ({ jsonrpc: "2.0", id, ...c })));
    if (!Array.isArray(r)) throw new Error(`Unexpected RPC answer: ${JSON.stringify(r).slice(0, 160)}`);
    const byId = new Map(r.map((x) => [x.id, x]));
    return calls.map((c, id) => {
      const x = byId.get(id);
      if (!x || x.error || x.result === undefined || x.result === null) throw new Error(`${c.method}: ${x?.error?.message ?? "no result"}`);
      return x.result;
    });
  }

  async tip() { return Number((await this.call(this.rpc, [{ method: "eth_blockNumber", params: [] }]))[0]); }

  async blocks(heights: number[]): Promise<ScannedBlock[]> {
    const raw = (await this.call(this.rpc, heights.map((h) => ({ method: "eth_getBlockByNumber", params: [hex(h), true] })))) as RpcBlock[];
    return raw.map((b) => {
      const seen = new Map<string, string>();
      const add = (a: string | null | undefined, tx: string) => { if (a && !seen.has(a.toLowerCase())) seen.set(a.toLowerCase(), tx); };
      for (const t of b.transactions) {
        add(t.from, t.hash);
        // A call that moves no ETH is not a receipt, and anyone can send one to any address.
        if (BigInt(t.value) > 0n) add(t.to, t.hash);
      }
      add(b.miner, "block reward");
      for (const w of b.withdrawals ?? []) add(w.address, "validator withdrawal");
      return {
        height: Number(b.number), hash: b.hash, time: new Date(Number(b.timestamp) * 1000), txCount: b.transactions.length,
        unaddressed: 0, source: this.rpc.client.key, participants: [...seen].map(([address, tx]) => ({ address, tx })),
      };
    });
  }

  async balances(addresses: string[]): Promise<Map<string, BalanceReading>> {
    if (!addresses.length) return new Map();
    const r = (await this.call(this.rpc, addresses.flatMap((a) => [
      { method: "eth_getBalance", params: [a, "latest"] }, { method: "eth_getTransactionCount", params: [a, "latest"] },
    ]))) as string[];
    return new Map(addresses.map((a, i) => [a, { balance: BigInt(r[2 * i]), totalReceived: null, txCount: Number(r[2 * i + 1]) }]));
  }

  private async scan(action: string, address: string, sort: "asc" | "desc", offset: number): Promise<ScanTx[]> {
    const r = await this.scout.client.get<{ result: ScanTx[] | string | null; message: string }>(
      `${this.scout.url}/api?module=account&action=${action}&address=${address}&sort=${sort}&page=1&offset=${offset}`);
    if (Array.isArray(r.result)) return r.result;
    if (/^no .*found/i.test(r.message)) return [];
    throw new Error(`Blockscout ${action}: ${r.message}`);
  }

  async history(address: string, current: BalanceReading): Promise<HistoryReading> {
    const [code] = (await this.call(this.rpc, [{ method: "eth_getCode", params: [address, "latest"] }])) as string[];
    // 0xef0100 marks an ordinary account with an EIP-7702 delegation, not a contract.
    if (code !== "0x" && !code.startsWith("0xef0100")) {
      return { kind: "CONTRACT", movements: [], firstActivityAt: null, lastIncomingAt: null, lastOutgoingAt: null, neverSpent: null, complete: false, reconciled: false,
        notes: ["Smart contract: its activity does not follow account rules, so it is not classified."] };
    }
    const sent = current.txCount ?? 0;
    const txs = await this.scan("txlist", address, "desc", PAGE);
    const internal = await this.scan("txlistinternal", address, "desc", PAGE);
    const complete = txs.length < PAGE && internal.length < PAGE;
    const notes: string[] = [];

    let sum = 0n;
    const byHash = new Map<string, Movement>();
    const add = (t: ScanTx, hash: string, fee: bigint) => {
      const out = t.from?.toLowerCase() === address;
      const value = t.isError === "1" ? 0n : BigInt(t.value);
      const amount = (t.to?.toLowerCase() === address ? value : 0n) - (out ? value : 0n) - fee;
      sum += amount;
      if (!out && amount === 0n) return; // zero-value or failed incoming calls are not activity of this wallet
      const known = byHash.get(hash);
      if (known) { known.amount += amount; if (out) known.direction = "OUT"; }
      else byHash.set(hash, { hash, height: Number(t.blockNumber), time: date(t.timeStamp), direction: out ? "OUT" : "IN", amount });
    };
    for (const t of txs) add(t, t.hash, t.from?.toLowerCase() === address ? BigInt(t.gasUsed ?? 0) * BigInt(t.gasPrice ?? 0) : 0n);
    for (const t of internal) add(t, t.transactionHash ?? t.hash, 0n);
    const movements = [...byHash.values()].sort((a, b) => b.time.getTime() - a.time.getTime());

    let lastIncomingAt = movements.find((m) => m.direction === "IN")?.time ?? null;
    let lastOutgoingAt = movements.find((m) => m.direction === "OUT")?.time ?? null;
    let firstActivityAt = movements.at(-1)?.time ?? null;
    if (!complete) {
      const oldest = [...(await this.scan("txlist", address, "asc", 1)), ...(await this.scan("txlistinternal", address, "asc", 1))].map((t) => Number(t.timeStamp));
      firstActivityAt = oldest.length ? new Date(Math.min(...oldest) * 1000) : null;
      notes.push(`Only the latest ${movements.length} movements were read.`);
    }
    if (sent > 0 && !lastOutgoingAt) {
      lastOutgoingAt = await this.lastSend(address, sent).catch(() => null);
      notes.push(lastOutgoingAt ? "Last outgoing transaction dated from archive account state." : "The account has sent transactions but the last one could not be dated.");
    }

    const reconciled = complete && sum === current.balance;
    if (!reconciled) {
      // Income that is not a transaction: staking withdrawals and block rewards.
      const extra = await this.protocolIncome(address);
      if (extra) {
        if (!lastIncomingAt || extra > lastIncomingAt) lastIncomingAt = extra;
        firstActivityAt ??= extra;
        notes.push("Receives staking withdrawals or block rewards, which are not transactions.");
      } else if (complete) notes.push("The listed transactions do not add up exactly to the balance (genesis allocation, old block rewards or missing internal transfers).");
    }
    return { kind: "ACCOUNT", movements, firstActivityAt, lastIncomingAt, lastOutgoingAt, neverSpent: sent === 0, complete, reconciled, notes, tokens: await this.tokens(address) };
  }

  /** Finds the block where the account's nonce reached its present value, narrowing down on archive state. */
  private async lastSend(address: string, nonce: number): Promise<Date> {
    let lo = 0;
    let hi = (await this.tip()) - this.confirmations;
    const PARTS = 16;
    while (hi - lo > 1) {
      const points = [...new Set(Array.from({ length: PARTS }, (_, i) => lo + Math.floor(((hi - lo) * (i + 1)) / PARTS)))].filter((p) => p > lo);
      const counts = (await this.call(this.archive, points.map((p) => ({ method: "eth_getTransactionCount", params: [address, hex(p)] })))) as string[];
      const i = counts.findIndex((c) => Number(c) >= nonce);
      if (i < 0) throw new Error("Nonce not reached in confirmed blocks");
      hi = points[i];
      if (i > 0) lo = points[i - 1];
    }
    const [b] = (await this.call(this.rpc, [{ method: "eth_getBlockByNumber", params: [hex(hi), false] }])) as RpcBlock[];
    return new Date(Number(b.timestamp) * 1000);
  }

  private async protocolIncome(address: string): Promise<Date | null> {
    const times: number[] = [];
    for (const path of ["withdrawals", "blocks-validated"]) {
      const r = await this.scout.client.get<{ items?: { timestamp?: string }[] }>(`${this.scout.url}/api/v2/addresses/${address}/${path}`);
      const t = r.items?.[0]?.timestamp;
      if (t) times.push(Date.parse(t));
    }
    return times.length ? new Date(Math.max(...times)) : null;
  }

  private async tokens(address: string): Promise<TokenReading[]> {
    const rows = await this.scout.client.get<TokenRow[]>(`${this.scout.url}/api/v2/addresses/${address}/token-balances`);
    return rows.filter(({ token: t, value }) => t.type === "ERC-20" && t.exchange_rate && t.decimals !== null && (!t.reputation || t.reputation === "ok")
      && Number(t.circulating_market_cap ?? 0) >= MIN_TOKEN_CAP_USD && value !== "0")
      .map(({ token: t, value }) => ({ contract: t.address_hash.toLowerCase(), symbol: (t.symbol ?? "?").slice(0, 24), name: (t.name ?? "").slice(0, 80), decimals: Number(t.decimals), amount: BigInt(value), priceUsd: t.exchange_rate! }));
  }
}
