import { ProviderClient, ProviderUnavailable, type HttpClient } from "../providers/client";
import { log } from "../log";
import { normalizeEvm } from "../domain/address";
import type { NetworkInfo } from "../../networks/types";
import { decodeBalances, encodeBalances, MULTICALL } from "./multicall";
import { gather, packs } from "./gather";
import type { BalanceReading, ChainAdapter, HistoryReading, Movement, ScannedBlock } from "./types";

type RpcTx = { hash: string; from: string; to: string | null; value: string };
type RpcBlock = { number: string; hash: string; timestamp: string; miner: string; transactions: RpcTx[]; withdrawals?: { address: string }[] };
type Call = { method: string; params: unknown[] };
type State = { nonce: number; balance: bigint };
type Search = { lo: number; hi: number; test: (s: State) => boolean };

export type NodeOptions = {
  /** Calls the source accepts in one request. */
  batch?: number;
  /** Higher tiers are used only while every node of the lower ones is paused or has refused. */
  tier?: number;
  /** Time between its requests, to send work where it will be answered first. The client enforces the pace itself. */
  paceMs?: number;
};
export type Node = [HttpClient, string, NodeOptions?];

export type EvmConfig = {
  info: NetworkInfo;
  confirmations: number;
  blockBatch: number;
  historyBatch: number;
  statesPerRequest: number;
  firstStep: number;
  blocksPerYear: number;
  /** Blocks in a day, in the slowest period of the chain. Bulk analysis dates events on this grid: exact dating takes three times as many state reads. */
  day: number;
  /** Unix time when the network went live. Used for block 0, whose own timestamp is missing or earlier than that. */
  genesisTime: number;
  /** Addresses of the protocol (null address, precompiles, system contracts) are not wallets. */
  skip?: (address: string) => boolean;
  /** Check every state read against the two rules below, and withhold the dates when one is broken. */
  checkStates?: boolean;
};

const ATTEMPTS = 5;
const REST_MS = 60_000;
const THROTTLED = /per second|capacity/i;
const hex = (n: number) => `0x${n.toString(16)}`;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A node of a chain, with the pace of its entry in src/networks. */
export const evmNode = (info: NetworkInfo, key: string, url: string, options: NodeOptions = {}): Node =>
  [new ProviderClient(key), url, { paceMs: info.sources.find((s) => s.key === key)!.minIntervalMs, ...options }];

/** The same node, kept for when the others are paused or refuse. */
export const backup = ([client, url, options]: Node): Node => [client, url, { ...options, tier: 1 }];

/** Null address, precompiles and the contracts that BNB Chain and Polygon keep at the first 65,536 addresses. */
export const isReserved = (address: string) => /^0x0{36}/.test(address);

/**
 * A list of nodes that can replace each other.
 *  - Plain: calls take turns, and each one stays with its node until that node refuses.
 *  - `archive`: each request goes to the node that is free first, so all of them work at once, each at its own pace.
 *    A node that refuses past state goes last for a minute.
 */
class Pool {
  private readonly nodes: { client: HttpClient; url: string; batch: number; tier: number; paceMs: number; freeAt: number; restUntil: number; used: number }[];
  private turn = 0;
  constructor(nodes: Node[], private readonly name: string, private readonly retryMs: number, private readonly archive = false) {
    this.nodes = nodes.map(([client, url, o]) => ({ client, url, batch: o?.batch ?? Infinity, tier: o?.tier ?? 0, paceMs: o?.paceMs ?? 0, freeAt: 0, restUntil: 0, used: 0 }));
  }

  /** Answers already received are kept: only the missing ones are asked again. */
  async call(calls: Call[]): Promise<unknown[]> {
    const got = new Map<number, unknown>();
    const out = new Set<Pool["nodes"][number]>();
    const throttles = new Map<Pool["nodes"][number], number>();
    let node: Pool["nodes"][number] | undefined;
    let last: unknown;
    let busy = false;
    for (;;) {
      const missing = calls.flatMap((c, id) => (got.has(id) ? [] : [{ jsonrpc: "2.0", id, ...c }]));
      if (!missing.length) return calls.map((_, id) => got.get(id));
      if (!node || this.archive || out.has(node)) {
        const open = this.nodes.filter((n) => !out.has(n));
        const up = await Promise.all(open.map((n) => n.client.available()));
        open.forEach((n, i) => { if (!up[i]) { out.add(n); busy = true; } });
        const now = Date.now();
        const tier = (n: Pool["nodes"][number]) => n.tier + (n.restUntil > now ? 100 : 0);
        const ready = (n: Pool["nodes"][number]) => (this.archive ? Math.max(0, n.freeAt - now) : 0);
        node = open.filter((n) => !out.has(n)).sort((a, b) => tier(a) - tier(b) || ready(a) - ready(b) || a.used - b.used)[0];
        if (!node) break;
        node.used = ++this.turn;
      }
      const pause = throttles.has(node) ? node.freeAt - Date.now() : 0;
      node.freeAt = Math.max(node.freeAt, Date.now()) + node.paceMs;
      // Per-second allowances are reported inside a successful answer and recover at once.
      if (pause > 0) await wait(pause);
      try {
        const asked = missing.slice(0, node.batch);
        const r = await node.client.post<{ id: number; result?: unknown; error?: { message: string } }[]>(node.url, asked);
        if (!Array.isArray(r)) throw new Error(`Unexpected RPC answer: ${JSON.stringify(r).slice(0, 160)}`);
        for (const x of r) if (!x.error && x.result !== undefined && x.result !== null) got.set(x.id, x.result);
        if (asked.every((m) => got.has(m.id))) { throttles.delete(node); continue; }
        // A real refusal matters more than a full allowance, which is only a matter of waiting.
        const errors = r.flatMap((x) => (x.error ? [x.error.message] : []));
        throw new Error(`${calls[0].method}: ${errors.find((m) => !THROTTLED.test(m)) ?? errors[0] ?? "no result"}`);
      } catch (e) {
        last = e;
        const throttled = THROTTLED.test(String(e));
        busy ||= throttled || e instanceof ProviderUnavailable;
        log.debug({ provider: node.client.key, method: calls[0].method, error: String(e).slice(0, 200) }, "node refused");
        const n = (throttles.get(node) ?? 0) + 1;
        if (throttled && n < ATTEMPTS) {
          throttles.set(node, n);
          node.freeAt = Math.max(node.freeAt, Date.now() + this.retryMs * n);
        } else {
          out.add(node);
          if (this.archive && !(e instanceof ProviderUnavailable)) node.restUntil = Date.now() + REST_MS;
        }
      }
    }
    // Another node could have answered, so this is a matter of waiting and not a fault of the request.
    // Past state exists for every address and block: when no archive gives it, the archives are at fault, never the wallet.
    if ((busy || this.archive) && !(last instanceof ProviderUnavailable)) throw new ProviderUnavailable(`${this.name} ${this.archive ? "archives" : "nodes"} are busy: ${String(last ?? "all paused").slice(0, 160)}`);
    throw last ?? new Error(`No ${this.name} node`);
  }
}

/**
 * EVM chains keep the balance and the count of sent transactions (nonce) of every account at every
 * block. For an ordinary account both follow simple rules, so first use, last spend and last change
 * can be located exactly with an archive node, without any third-party index:
 *  - the nonce never decreases, and changes only when the owner sends;
 *  - while the nonce stays the same, the balance can only grow.
 * This also covers what transaction lists miss: internal transfers, deposits from another chain, block rewards and withdrawals.
 */
export class EvmAdapter implements ChainAdapter {
  readonly key: string;
  readonly confirmations: number;
  readonly blockBatch: number;
  readonly balanceBatch = 400;
  readonly historyBatch: number;
  readonly firstStep: number;
  readonly blocksPerYear: number;
  private readonly nodes: Pool;
  private readonly archives: Pool;

  /** `nodes` serve blocks and present state, `archives` any past state. */
  constructor(private readonly config: EvmConfig, nodes: Node[], archives: Node[], private readonly gatherMs = 40, retryMs = 600) {
    this.key = config.info.key;
    this.confirmations = config.confirmations;
    this.blockBatch = config.blockBatch;
    this.historyBatch = config.historyBatch;
    this.firstStep = config.firstStep;
    this.blocksPerYear = config.blocksPerYear;
    this.nodes = new Pool(nodes, config.info.name, retryMs);
    this.archives = new Pool(archives, config.info.name, retryMs, true);
  }

  normalize(address: string) { return normalizeEvm(address); }

  async tip() { return Number((await this.nodes.call([{ method: "eth_blockNumber", params: [] }]))[0]); }

  private async rawBlocks(heights: number[]) {
    return (await this.nodes.call(heights.map((h) => ({ method: "eth_getBlockByNumber", params: [hex(h), true] })))) as RpcBlock[];
  }

  private time(b: RpcBlock) { return new Date((Number(b.number) === 0 ? this.config.genesisTime : Number(b.timestamp)) * 1000); }

  async blocks(heights: number[]): Promise<ScannedBlock[]> {
    return (await this.rawBlocks(heights)).map((b) => {
      const seen = new Map<string, string>();
      const add = (a: string | null | undefined, tx: string) => {
        const address = a?.toLowerCase();
        if (address && !seen.has(address) && !this.config.skip?.(address)) seen.set(address, tx);
      };
      for (const t of b.transactions) {
        add(t.from, t.hash);
        // A call that moves no coins is not a receipt, and anyone can send one to any address.
        if (BigInt(t.value) > 0n) add(t.to, t.hash);
      }
      add(b.miner, "block reward");
      for (const w of b.withdrawals ?? []) add(w.address, "validator withdrawal");
      return {
        height: Number(b.number), hash: b.hash, time: this.time(b), txCount: b.transactions.length,
        unaddressed: 0, source: `${this.key}-rpc`, participants: [...seen].map(([address, tx]) => ({ address, tx })),
      };
    });
  }

  async balances(addresses: string[]): Promise<Map<string, BalanceReading>> {
    if (!addresses.length) return new Map();
    const [r] = (await this.nodes.call([{ method: "eth_call", params: [{ to: MULTICALL, data: encodeBalances(addresses) }, "latest"] }])) as string[];
    const values = decodeBalances(r, addresses.length);
    return new Map(addresses.map((a, i) => [a, { balance: values[i], totalReceived: null, txCount: null }]));
  }

  /** Reads of every wallet being analysed at this moment travel together in as few requests as possible. */
  private readonly stateAt = gather<{ address: string; height: number }, State>((all) => packs(all, this.config.statesPerRequest), async (list) => {
    const r = (await this.archives.call(list.flatMap((x) => [
      { method: "eth_getTransactionCount", params: [x.address, hex(x.height)] }, { method: "eth_getBalance", params: [x.address, hex(x.height)] },
    ]))) as string[];
    return list.map((_, k) => ({ nonce: Number(r[2 * k]), balance: BigInt(r[2 * k + 1]) }));
  }, () => this.gatherMs);

  private async states(address: string, heights: number[]): Promise<Map<number, State>> {
    const read = await Promise.all(heights.map((h) => this.stateAt({ address, height: h })));
    return new Map(heights.map((h, i) => [h, read[i]]));
  }

  /** First point of the grid where each test holds. All searches advance together and share requests. */
  private async locate(address: string, searches: Search[], height: (point: number) => number, all: Map<number, State>): Promise<number[]> {
    for (;;) {
      const open = searches.filter((s) => s.hi - s.lo > 1);
      if (!open.length) return searches.map((s) => height(s.hi));
      const mid = open.map((s) => Math.floor((s.lo + s.hi) / 2));
      const seen = await this.states(address, [...new Set(mid.map(height))]);
      for (const [h, s] of seen) all.set(h, s);
      open.forEach((s, i) => {
        if (s.test(seen.get(height(mid[i]))!)) s.hi = mid[i]; else s.lo = mid[i];
      });
    }
  }

  async history(address: string, current: BalanceReading, exact = false): Promise<HistoryReading> {
    const { day, info } = this.config;
    const [code] = (await this.nodes.call([{ method: "eth_getCode", params: [address, "latest"] }])) as string[];
    const none = { movements: [], firstActivityAt: null, lastIncomingAt: null, lastOutgoingAt: null };
    // 0xef0100 marks an ordinary account with an EIP-7702 delegation, not a contract.
    if (code !== "0x" && !code.startsWith("0xef0100")) {
      return { kind: "CONTRACT", ...none, neverSpent: null, complete: false, reconciled: false, notes: ["Smart contract: its activity does not follow account rules, so it is not classified."] };
    }
    const top = (await this.tip()) - this.confirmations;
    const now = (await this.states(address, [top])).get(top)!;
    const tokens = await this.tokens(address);
    if (now.nonce === 0 && now.balance === 0n) {
      // Either funded after `top`, or empty: never used, or a contract that was destroyed and left no trace in the state.
      if (this.config.checkStates) {
        return {
          kind: "ACCOUNT", ...none, neverSpent: null, complete: false, maybeNewer: true, reconciled: false, tokens, sentCount: 0,
          notes: [current.balance > 0n ? "The balance moved while it was being analysed." : "The account is empty and has sent nothing: never used, or a contract that was destroyed. Its state does not tell which."],
        };
      }
      return { kind: "ACCOUNT", ...none, neverSpent: true, complete: true, reconciled: current.balance === 0n, notes: [], tokens, sentCount: 0 };
    }

    const grid = exact ? 1 : day;
    const end = Math.ceil(top / grid);
    const searches: Search[] = [
      { lo: -1, hi: end, test: (s) => s.nonce > 0 || s.balance > 0n },
      { lo: -1, hi: end, test: (s) => s.nonce === now.nonce && s.balance === now.balance },
    ];
    if (now.nonce > 0) searches.push({ lo: -1, hi: end, test: (s) => s.nonce >= now.nonce });
    const all = new Map([[top, now]]);
    const [first, change, sent] = await this.locate(address, searches, (p) => Math.min(top, p * grid), all) as [number, number, number | undefined];

    if (this.config.checkStates && !this.consistent(all)) {
      return {
        kind: "ACCOUNT", ...none, neverSpent: now.nonce > 0 ? false : null, complete: false, maybeNewer: true, reconciled: false, tokens, sentCount: now.nonce,
        notes: [`${info.symbol} left this account without a transaction of its own (a delegated account or a signed permission), so its dates cannot be located from account state.`],
      };
    }
    const heights = [...new Set([first, change, ...(sent === undefined ? [] : [sent])])].sort((a, b) => b - a);
    const blocks = await this.rawBlocks(heights);
    const state = exact ? await this.states(address, [...new Set(heights.flatMap((h) => (h > 0 ? [h - 1, h] : [h])))]) : null;
    const times = new Map(heights.map((h, i) => [h, this.time(blocks[i])]));
    const movements = !state ? [] : heights.map((h, i): Movement => {
      const direction = state.get(h)!.nonce > (state.get(h - 1)?.nonce ?? 0) ? "OUT" : "IN";
      const tx = blocks[i].transactions.filter((t) => (direction === "OUT" ? t.from.toLowerCase() === address : t.to?.toLowerCase() === address && BigInt(t.value) > 0n)).at(-1);
      // Internal transfers, rewards and withdrawals have no transaction of their own addressed to the account.
      return { hash: tx?.hash ?? `block:${h}`, height: h, time: times.get(h)!, direction, amount: state.get(h)!.balance - (state.get(h - 1)?.balance ?? 0n) };
    });
    const notes = [exact ? "First use, last change and last spend were located to the exact block from account state on an archive node. Movements in between are not listed."
      : "First use, last change and last spend were dated to within about a day from account state on an archive node. Verify the wallet to locate the exact transactions."];
    const received = sent === undefined || change > sent;
    if (!received) notes.push("The last receipt is older than the last spend and was not dated.");
    const reconciled = now.balance === current.balance;
    if (!reconciled) notes.push("The balance moved while it was being analysed.");
    return {
      kind: "ACCOUNT", movements, firstActivityAt: times.get(first)!, lastIncomingAt: received ? times.get(change)! : null,
      lastOutgoingAt: sent === undefined ? null : times.get(sent)!, neverSpent: sent === undefined, complete: true, reconciled, notes, tokens, sentCount: now.nonce, toleranceMs: exact ? 0 : 2 * 86_400_000,
    };
  }

  /** False when the balance fell while the nonce stayed the same. A count that goes down can only be a wrong answer. */
  private consistent(all: Map<number, State>): boolean {
    const list = [...all].sort(([a], [b]) => a - b);
    const wrong = list.some(([h, s], i) => (h === 0 && s.nonce > 0) || (i > 0 && s.nonce < list[i - 1][1].nonce));
    if (wrong) throw new Error("The archive nodes gave contradictory answers about past state");
    return list.every(([, s], i) => i === 0 || s.nonce > list[i - 1][1].nonce || s.balance >= list[i - 1][1].balance);
  }

  private async tokens(address: string) {
    const { tokens } = this.config.info;
    if (!tokens.length) return [];
    const data = `0x70a08231${address.slice(2).padStart(64, "0")}`;
    const r = (await this.nodes.call(tokens.map((t) => ({ method: "eth_call", params: [{ to: t.contract, data }, "latest"] })))) as string[];
    return tokens.map((t, i) => ({ contract: t.contract, amount: BigInt(r[i].slice(0, 66)) }));
  }
}
