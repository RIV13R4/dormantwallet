import type { HttpClient } from "../providers/client";
import { log } from "../log";
import { normalizeEvm } from "../domain/address";
import { ETH_TOKENS } from "../domain/tokens";
import { decodeBalances, encodeBalances, MULTICALL } from "./multicall";
import type { BalanceReading, ChainAdapter, HistoryReading, Movement, ScannedBlock } from "./types";

type RpcTx = { hash: string; from: string; to: string | null; value: string };
type RpcBlock = { number: string; hash: string; timestamp: string; miner: string; transactions: RpcTx[]; withdrawals?: { address: string }[] };
type Call = { method: string; params: unknown[] };
type Node = [HttpClient, string];
type State = { nonce: number; balance: bigint };
type Search = { lo: number; hi: number; test: (s: State) => boolean };

/** Block 0 carries no timestamp. This is when the network went live. */
const GENESIS_TIME = 1_438_269_973;
/** Few, small steps: free nodes limit the number of state reads, not of requests. */
const PARTS = 4;
const hex = (n: number) => `0x${n.toString(16)}`;

/**
 * Ethereum keeps the balance and the count of sent transactions (nonce) of every account at every
 * block. For an ordinary account both follow simple rules, so first use, last spend and last change
 * can be located exactly with an archive node, without any third-party index:
 *  - the nonce never decreases, and changes only when the owner sends;
 *  - while the nonce stays the same, the balance can only grow.
 * This also covers what transaction lists miss: internal transfers, block rewards and withdrawals.
 */
export class EthereumAdapter implements ChainAdapter {
  readonly key = "ethereum";
  readonly confirmations = 12;
  readonly blockBatch = 10;
  readonly balanceBatch = 400;
  readonly firstStep = 16_384;
  readonly blocksPerYear = 2_628_000;

  /** `nodes` serve blocks and present state, `archives` any past state. Each list is tried in turn. */
  constructor(private readonly nodes: Node[], private readonly archives: Node[]) {}

  normalize(address: string) { return normalizeEvm(address); }

  private turn = 0;
  private async call(pool: Node[], calls: Call[], rotate = false): Promise<unknown[]> {
    let last: unknown;
    const start = rotate ? this.turn++ : 0;
    for (let k = 0; k < pool.length; k++) {
      const [client, url] = pool[(start + k) % pool.length];
      if (k < pool.length - 1 && !(await client.available())) continue;
      for (let attempt = 0; attempt < 3; attempt++) try {
        const r = await client.post<{ id: number; result?: unknown; error?: { message: string } }[]>(url, calls.map((c, id) => ({ jsonrpc: "2.0", id, ...c })));
        if (!Array.isArray(r)) throw new Error(`Unexpected RPC answer: ${JSON.stringify(r).slice(0, 160)}`);
        const byId = new Map(r.map((x) => [x.id, x]));
        return calls.map((c, id) => {
          const x = byId.get(id);
          if (!x || x.error || x.result === undefined || x.result === null) throw new Error(`${c.method}: ${x?.error?.message ?? "no result"}`);
          return x.result;
        });
      } catch (e) {
        last = e;
        log.debug({ provider: client.key, method: calls[0].method, error: String(e).slice(0, 200) }, "node refused");
        // Per-second allowances are reported inside a successful answer and recover at once.
        if (!/per second|capacity/i.test(String(e))) break;
        await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)));
      }
    }
    throw last;
  }

  async tip() { return Number((await this.call(this.nodes, [{ method: "eth_blockNumber", params: [] }], true))[0]); }

  private async rawBlocks(heights: number[]) {
    return (await this.call(this.nodes, heights.map((h) => ({ method: "eth_getBlockByNumber", params: [hex(h), true] })), true)) as RpcBlock[];
  }

  async blocks(heights: number[]): Promise<ScannedBlock[]> {
    return (await this.rawBlocks(heights)).map((b) => {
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
        height: Number(b.number), hash: b.hash, time: blockTime(b), txCount: b.transactions.length,
        unaddressed: 0, source: "ethereum-rpc", participants: [...seen].map(([address, tx]) => ({ address, tx })),
      };
    });
  }

  async balances(addresses: string[]): Promise<Map<string, BalanceReading>> {
    if (!addresses.length) return new Map();
    const [r] = (await this.call(this.nodes, [{ method: "eth_call", params: [{ to: MULTICALL, data: encodeBalances(addresses) }, "latest"] }], true)) as string[];
    const values = decodeBalances(r, addresses.length);
    return new Map(addresses.map((a, i) => [a, { balance: values[i], totalReceived: null, txCount: null }]));
  }

  private async states(address: string, heights: number[]): Promise<Map<number, State>> {
    const out = new Map<number, State>();
    for (let i = 0; i < heights.length; i += 30) {
      const part = heights.slice(i, i + 30);
      const r = (await this.call(this.archives, part.flatMap((h) => [
        { method: "eth_getTransactionCount", params: [address, hex(h)] }, { method: "eth_getBalance", params: [address, hex(h)] },
      ]))) as string[];
      part.forEach((h, k) => out.set(h, { nonce: Number(r[2 * k]), balance: BigInt(r[2 * k + 1]) }));
    }
    return out;
  }

  /** First block where each test holds. All searches advance together and share requests. */
  private async locate(address: string, searches: Search[]): Promise<number[]> {
    for (;;) {
      const open = searches.filter((s) => s.hi - s.lo > 1);
      if (!open.length) return searches.map((s) => s.hi);
      const grid = open.map((s) => {
        const points = Array.from({ length: PARTS - 1 }, (_, i) => s.lo + Math.max(1, Math.floor(((s.hi - s.lo) * (i + 1)) / PARTS)));
        return [...new Set(points)].filter((p) => p < s.hi);
      });
      const seen = await this.states(address, [...new Set(grid.flat())]);
      open.forEach((s, i) => {
        for (const p of grid[i]) {
          if (s.test(seen.get(p)!)) { s.hi = p; break; }
          s.lo = p;
        }
      });
    }
  }

  async history(address: string, current: BalanceReading): Promise<HistoryReading> {
    const [code] = (await this.call(this.nodes, [{ method: "eth_getCode", params: [address, "latest"] }], true)) as string[];
    const none = { movements: [], firstActivityAt: null, lastIncomingAt: null, lastOutgoingAt: null };
    // 0xef0100 marks an ordinary account with an EIP-7702 delegation, not a contract.
    if (code !== "0x" && !code.startsWith("0xef0100")) {
      return { kind: "CONTRACT", ...none, neverSpent: null, complete: false, reconciled: false, notes: ["Smart contract: its activity does not follow account rules, so it is not classified."] };
    }
    const top = (await this.tip()) - this.confirmations;
    const now = (await this.states(address, [top])).get(top)!;
    const tokens = await this.tokens(address);
    if (now.nonce === 0 && now.balance === 0n) return { kind: "ACCOUNT", ...none, neverSpent: true, complete: true, reconciled: current.balance === 0n, notes: [], tokens, sentCount: 0 };

    const searches: Search[] = [
      { lo: -1, hi: top, test: (s) => s.nonce > 0 || s.balance > 0n },
      { lo: -1, hi: top, test: (s) => s.nonce === now.nonce && s.balance === now.balance },
    ];
    if (now.nonce > 0) searches.push({ lo: -1, hi: top, test: (s) => s.nonce >= now.nonce });
    const [first, change, sent] = await this.locate(address, searches) as [number, number, number | undefined];

    const heights = [...new Set([first, change, ...(sent === undefined ? [] : [sent])])].sort((a, b) => b - a);
    const blocks = await this.rawBlocks(heights);
    const state = await this.states(address, [...new Set(heights.flatMap((h) => (h > 0 ? [h - 1, h] : [h])))]);
    const times = new Map(heights.map((h, i) => [h, blockTime(blocks[i])]));
    const movements = heights.map((h, i): Movement => {
      const direction = state.get(h)!.nonce > (state.get(h - 1)?.nonce ?? 0) ? "OUT" : "IN";
      const tx = blocks[i].transactions.filter((t) => (direction === "OUT" ? t.from.toLowerCase() === address : t.to?.toLowerCase() === address && BigInt(t.value) > 0n)).at(-1);
      // Internal transfers, rewards and withdrawals have no transaction of their own addressed to the account.
      return { hash: tx?.hash ?? `block:${h}`, height: h, time: times.get(h)!, direction, amount: state.get(h)!.balance - (state.get(h - 1)?.balance ?? 0n) };
    });
    const notes = ["First use, last change and last spend were located exactly from account state on an archive node. Movements in between are not listed."];
    const received = sent === undefined || change > sent;
    if (!received) notes.push("The last receipt is older than the last spend and was not dated.");
    const reconciled = now.balance === current.balance;
    if (!reconciled) notes.push("The balance moved while it was being analysed.");
    return {
      kind: "ACCOUNT", movements, firstActivityAt: times.get(first)!, lastIncomingAt: received ? times.get(change)! : null,
      lastOutgoingAt: sent === undefined ? null : times.get(sent)!, neverSpent: sent === undefined, complete: true, reconciled, notes, tokens, sentCount: now.nonce,
    };
  }

  private async tokens(address: string) {
    const data = `0x70a08231${address.slice(2).padStart(64, "0")}`;
    const r = (await this.call(this.nodes, ETH_TOKENS.map((t) => ({ method: "eth_call", params: [{ to: t.contract, data }, "latest"] })), true)) as string[];
    return ETH_TOKENS.map((t, i) => ({ contract: t.contract, amount: BigInt(r[i].slice(0, 66)) }));
  }
}

const blockTime = (b: RpcBlock) => new Date((Number(b.timestamp) || GENESIS_TIME) * 1000);
