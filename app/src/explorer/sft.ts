import { Address, Cell, TupleItem, TupleReader } from '@ton/core';
import {
  decodeSftBody, isGenuineSftWallet, multiWalletCode, multiWalletStateInit, MultiKind, MultiMinterState, parseSftWalletData, readMultiKind,
  readMultiMinter, SftMsg,
} from '@egg/sdk';
import { tonapiFetch } from '../chain/tonapi';
import { cfg } from '../config';

// The rare eggs (the SFT-Jetton in multi-jetton/) as the chain sees them. Tonviewer and TonAPI do not know this standard, so the
// explorer reads it itself: the minter's get-methods through TonAPI, transactions and account storage through toncenter v3, and every
// message body through the SDK's decoder. Nothing here comes from our bot.

const V3 = cfg.network === 'testnet' ? 'https://testnet.toncenter.com/api/v3' : 'https://toncenter.com/api/v3';
const GAP = cfg.toncenterKey ? 120 : 1100; // toncenter: about one request a second without a key
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let tail: Promise<unknown> = Promise.resolve();

async function v3<T>(path: string): Promise<T> {
  const run = async (): Promise<T> => {
    for (let i = 0; ; i++) {
      const res = await fetch(`${V3}${path}`, { headers: cfg.toncenterKey ? { 'X-API-Key': cfg.toncenterKey } : undefined }).catch(() => null);
      await sleep(GAP);
      if (res?.ok) return (await res.json()) as T;
      if (i >= 4 || (res && res.status !== 429 && res.status < 500)) throw new Error(`toncenter ${res?.status ?? 'network'}`);
      await sleep(800 * (i + 1));
    }
  };
  const p = tail.then(run, run);
  tail = p.catch(() => undefined);
  return p;
}

// ---------------------------------------------------------------- the minter and its kinds

/** How each kind looks: the contract stores name, symbol and emoji; pictures and colours live next to the app (public/sft/). */
export const KIND_LOOK: Record<number, { image: string; color: string; description: string }> = {
  1: { image: '/sft/egg.svg', color: '#e9dcc4', description: 'The plain egg. Every drop starts as one.' },
  2: { image: '/sft/golden.svg', color: '#f2b705', description: 'A golden egg, a rare drop.' },
  3: { image: '/sft/diamond.svg', color: '#7fb4ff', description: 'A diamond egg: rare.' },
  4: { image: '/sft/cocoon.svg', color: '#6a4cff', description: 'The cocoon: the rarest kind.' },
};

export interface SftKind extends MultiKind { name: string; symbol: string; emoji: string; image: string; color: string; description: string }
export interface SftMinter { address: Address; state: MultiMinterState; kinds: SftKind[] }

export const sftMinterAddress = (): Address | null => {
  try { return cfg.sftMinter ? Address.parse(cfg.sftMinter) : null; } catch { return null; }
};

/** A TonAPI get-method call, with its stack as a TupleReader (the SDK's readers take that). */
async function getter(address: Address, method: string, args: TupleItem[] = []): Promise<TupleReader> {
  const q = args.map((a) => (a.type === 'int' ? `args=${a.value.toString()}` : '')).filter(Boolean).join('&');
  const res = await tonapiFetch(`/v2/blockchain/accounts/${address.toRawString()}/methods/${method}${q ? `?${q}` : ''}`);
  const j = (await res.json()) as { exit_code?: number; stack?: { type: string; num?: string; cell?: string; slice?: string }[] };
  if (!res.ok || j.exit_code !== 0 || !j.stack) throw new Error(`getter ${method} failed`);
  const items: TupleItem[] = j.stack.map((x) => {
    // TonAPI writes numbers in hex, negative ones as -0x…
    if (x.type === 'num') return { type: 'int', value: x.num!.startsWith('-') ? -BigInt(x.num!.slice(1)) : BigInt(x.num!) };
    if (x.type === 'cell') return { type: 'cell', cell: Cell.fromBoc(Buffer.from(x.cell!, 'hex'))[0] };
    if (x.type === 'slice') return { type: 'slice', cell: Cell.fromBoc(Buffer.from(x.slice!, 'hex'))[0] };
    return { type: 'null' };
  });
  return new TupleReader(items);
}

const DEFAULT_KIND_IDS = [1, 2, 3, 4];

export async function readSftMinter(address: Address, extraKindIds: number[] = []): Promise<SftMinter> {
  const run = (m: string, a?: TupleItem[]) => getter(address, m, a);
  const state = await readMultiMinter(run);
  const ids = [...new Set([...DEFAULT_KIND_IDS, ...extraKindIds])].sort((a, b) => a - b);
  const kinds: SftKind[] = [];
  for (const id of ids) {
    const k = await readMultiKind(run, id).catch(() => null);
    if (!k) continue;
    const look = KIND_LOOK[id] ?? { image: '', color: '#c9c9c9', description: '' };
    kinds.push({
      ...k, name: k.meta.name ?? `Kind ${id}`, symbol: k.meta.symbol ?? String(id), emoji: k.meta.emoji ?? '🥚',
      image: k.meta.image ?? look.image, color: look.color, description: k.meta.description ?? look.description,
    });
  }
  return { address, state, kinds };
}

// ---------------------------------------------------------------- transactions

interface V3Msg { source: string | null; destination: string | null; opcode: string | null; value: string | null; bounced: boolean | null; message_content?: { body?: string } | null }
interface V3Tx { account: string; hash: string; lt: string; now: number; in_msg: V3Msg | null; out_msgs: V3Msg[]; description: { aborted?: boolean; compute_ph?: { exit_code?: number; success?: boolean }; action?: { success?: boolean } } }

export interface Msg { from: string | null; to: string | null; value: bigint; bounced: boolean; opcode: number | null; sft: SftMsg | null; comment: string | null }
export interface Tx { hash: string; lt: bigint; now: number; account: string; ok: boolean; exit: number | null; in: Msg | null; outs: Msg[] }

const raw = (a: string | null) => (a ? Address.parseRaw(a).toRawString() : null);
export const b64hex = (h: string) => Buffer.from(h, 'base64').toString('hex');

function msg(m: V3Msg): Msg {
  let body: Cell | null = null;
  try { body = m.message_content?.body ? Cell.fromBase64(m.message_content.body) : null; } catch { body = null; }
  let sft: SftMsg | null = null;
  let comment: string | null = null;
  if (body) {
    let s = body.beginParse();
    // a bounced body starts with 0xFFFFFFFF, then the first 256 bits of the original
    if (m.bounced && s.remainingBits >= 32 && s.preloadUint(32) === 0xffffffff) { s.skip(32); body = s.asCell(); s = body.beginParse(); }
    sft = decodeSftBody(body);
    if (!sft && s.remainingBits >= 32 && s.preloadUint(32) === 0) { try { s.skip(32); comment = s.loadStringTail(); } catch { comment = null; } }
  }
  const opcode = m.opcode ? Number(BigInt(m.opcode) & 0xffffffffn) : null;
  return { from: raw(m.source), to: raw(m.destination), value: BigInt(m.value ?? '0'), bounced: !!m.bounced, opcode, sft, comment };
}

function tx(t: V3Tx): Tx {
  const ok = !t.description.aborted && t.description.compute_ph?.success !== false;
  return { hash: b64hex(t.hash), lt: BigInt(t.lt), now: t.now, account: raw(t.account)!, ok, exit: t.description.compute_ph?.exit_code ?? null, in: t.in_msg ? msg(t.in_msg) : null, outs: t.out_msgs.map(msg) };
}

/** All transactions of up to ~25 accounts at once (newest first), at most `max`. */
async function txsOf(accounts: string[], max = 2000): Promise<Tx[]> {
  const out: Tx[] = [];
  const PAGE = 256;
  for (let offset = 0; offset < max; offset += PAGE) {
    const qs = accounts.map((a) => `account=${encodeURIComponent(a)}`).join('&');
    const j = await v3<{ transactions: V3Tx[] }>(`/transactions?${qs}&limit=${PAGE}&offset=${offset}&sort=desc`);
    out.push(...j.transactions.map(tx));
    if (j.transactions.length < PAGE) break;
  }
  return out;
}

// ---------------------------------------------------------------- wallets

export interface SftWallet { address: string; owner: string; balances: Map<number, bigint>; claimed: Map<number, bigint>; genuine: boolean; deployed: boolean; ton: bigint }

export const walletFor = (owner: Address, minter: Address, certKey: string) =>
  multiWalletStateInit(owner, minter, Buffer.from(certKey, 'hex')).address;

const WALLET_CODE_HASH = () => multiWalletCode().hash().toString('base64');

interface V3State { address: string; status: string; balance: string; code_hash?: string | null; data_boc?: string | null }

/** Storage of many accounts in one call: the wallets that really are this minter's SFT wallets, parsed. */
async function walletsByAddress(addresses: string[], minter: Address, certKey: string): Promise<Map<string, SftWallet>> {
  const out = new Map<string, SftWallet>();
  for (let i = 0; i < addresses.length; i += 100) {
    const part = addresses.slice(i, i + 100);
    const j = await v3<{ accounts: V3State[] }>(`/accountStates?${part.map((a) => `address=${encodeURIComponent(a)}`).join('&')}&include_boc=true`);
    for (const a of j.accounts) {
      if (a.status !== 'active' || !a.data_boc) continue;
      try {
        const st = parseSftWalletData(Cell.fromBase64(a.data_boc));
        const addr = Address.parseRaw(a.address);
        const genuine = a.code_hash === WALLET_CODE_HASH() && isGenuineSftWallet(addr, st, minter, certKey);
        out.set(addr.toRawString(), { address: addr.toRawString(), owner: st.owner.toRawString(), balances: st.balances, claimed: st.claimed, genuine, deployed: true, ton: BigInt(a.balance) });
      } catch { /* not an SFT wallet */ }
    }
  }
  return out;
}

/** One owner's SFT wallet (computed locally, so it works even before it exists). */
export async function readOwnerWallet(owner: Address, m: SftMinter): Promise<{ wallet: SftWallet; txs: Tx[] }> {
  const address = walletFor(owner, m.address, m.state.certKey).toRawString();
  const [states, txs] = await Promise.all([walletsByAddress([address], m.address, m.state.certKey), txsOf([address], 512)]);
  const wallet = states.get(address) ?? { address, owner: owner.toRawString(), balances: new Map(), claimed: new Map(), genuine: true, deployed: false, ton: 0n };
  return { wallet, txs };
}

/** If `address` is itself an SFT wallet of this minter, its owner. */
export async function ownerOfWallet(address: Address, m: SftMinter): Promise<string | null> {
  const st = await walletsByAddress([address.toRawString()], m.address, m.state.certKey).catch(() => new Map<string, SftWallet>());
  const w = st.get(address.toRawString());
  return w?.genuine ? w.owner : null;
}

// ---------------------------------------------------------------- the whole token: every wallet and every move

export interface SftIndex { wallets: SftWallet[]; txs: Tx[]; kindIds: number[]; complete: boolean; at: number }

const MAX_WALLETS = 3000;

/**
 * Finds every SFT wallet by walking the money: a wallet gets its first eggs from the minter (a mint), by claiming (it asks the minter to
 * reserve the amounts) or from another wallet (an internal transfer). So start at the minter, then follow every internal transfer out
 * of every wallet found. Then read all of them in batches of 100 and keep only the genuine ones.
 *
 * This runs in the browser and is fine for thousands of wallets; for millions the same walk belongs in an indexer (docs/EXPLORER.md).
 */
export async function indexSft(m: SftMinter, onProgress?: (found: number) => void): Promise<SftIndex> {
  const minterRaw = m.address.toRawString();
  const minterTxs = await txsOf([minterRaw], 5000);
  const kindIds = new Set<number>();
  const wallets = new Set<string>();
  const all: Tx[] = [...minterTxs];
  for (const t of minterTxs) {
    const s = t.in?.sft;
    if (s?.op === 'register_kind' && t.ok) kindIds.add(s.kindId);
    if (t.ok && t.in?.from && (s?.op === 'claim_reserve' || s?.op === 'burn_notification' || s?.op === 'convert_request')) wallets.add(t.in.from);
    for (const o of t.outs) if (o.to && (o.sft?.op === 'internal_transfer' || o.sft?.op === 'claim_grant')) wallets.add(o.to);
  }
  let frontier = [...wallets];
  let complete = true;
  while (frontier.length) {
    const next: string[] = [];
    for (let i = 0; i < frontier.length; i += 25) {
      const txs = await txsOf(frontier.slice(i, i + 25), 4000);
      all.push(...txs);
      for (const t of txs) for (const o of t.outs) {
        if (o.to && o.sft?.op === 'internal_transfer' && !wallets.has(o.to)) { wallets.add(o.to); next.push(o.to); }
      }
      onProgress?.(wallets.size);
    }
    if (wallets.size > MAX_WALLETS) { complete = false; break; }
    frontier = next;
  }
  const states = await walletsByAddress([...wallets], m.address, m.state.certKey);
  const genuine = [...states.values()].filter((w) => w.genuine);
  const ok = new Set([minterRaw, ...genuine.map((w) => w.address)]);
  const seen = new Set<string>();
  const txs = all.filter((t) => ok.has(t.account) && !seen.has(t.hash) && seen.add(t.hash)).sort((a, b) => (a.lt === b.lt ? 0 : a.lt > b.lt ? -1 : 1));
  return { wallets: genuine, txs, kindIds: [...kindIds], complete, at: Date.now() };
}

// ---------------------------------------------------------------- events: what happened, in words

export type SftEvent =
  | { type: 'transfer'; tx: Tx; kindId: number; amount: bigint; from: string | null; to: string; comment: string | null }
  | { type: 'claim'; tx: Tx; owner: string; amounts: Map<number, bigint> }
  | { type: 'burn'; tx: Tx; owner: string; kindId: number; amount: bigint }
  | { type: 'register'; tx: Tx; kindId: number; maxSupply: bigint; name: string };

/**
 * Events from the receiving side, so each one is counted once: an internal transfer that a wallet accepted is a transfer to its owner
 * (from the sender named inside it; nobody = a mint), a claim grant a wallet accepted is a claim, a burn notification the minter
 * accepted is a burn. `ownerOf` maps a wallet to its owner.
 */
export function eventsOf(txs: Tx[], ownerOf: (wallet: string) => string | null, minter: Address): SftEvent[] {
  const minterRaw = minter.toRawString();
  const out: SftEvent[] = [];
  for (const t of txs) {
    const s = t.in?.sft;
    if (!s || !t.ok || t.in?.bounced) continue;
    if (s.op === 'internal_transfer') {
      const to = ownerOf(t.account);
      if (to) out.push({ type: 'transfer', tx: t, kindId: s.kindId, amount: s.amount, from: s.from?.toRawString() ?? null, to, comment: s.comment });
    } else if (s.op === 'claim_grant' && t.in?.from === minterRaw && s.granted.size) {
      const owner = ownerOf(t.account);
      if (owner) out.push({ type: 'claim', tx: t, owner, amounts: s.granted });
    } else if (s.op === 'burn_notification' && t.account === minterRaw) {
      out.push({ type: 'burn', tx: t, owner: s.owner.toRawString(), kindId: s.kindId, amount: s.amount });
    } else if (s.op === 'register_kind' && t.account === minterRaw) {
      out.push({ type: 'register', tx: t, kindId: s.kindId, maxSupply: s.maxSupply, name: s.meta.name ?? `Kind ${s.kindId}` });
    }
  }
  return out;
}

// ---------------------------------------------------------------- one transaction, its whole trace

export interface TraceNode { tx: Tx; children: TraceNode[] }
export interface Trace { root: TraceNode; txs: Tx[]; wallets: Map<string, SftWallet>; incomplete: boolean }

/** The whole chain of messages a transaction belongs to (toncenter's trace), decoded. Accepts a hex or base64 hash. */
export async function readTrace(hash: string, m: SftMinter | null): Promise<Trace | null> {
  const hex = /^[0-9a-f]{64}$/i.test(hash) ? hash.toLowerCase() : b64hex(hash);
  type N = { tx_hash: string; children: N[] };
  const j = await v3<{ traces: { trace: N; transactions: Record<string, V3Tx>; is_incomplete: boolean }[] }>(`/traces?tx_hash=${hex}`);
  const t = j.traces?.[0];
  if (!t) return null;
  const build = (n: N): TraceNode => ({ tx: tx(t.transactions[n.tx_hash]), children: n.children.map(build) });
  const root = build(t.trace);
  const txs = Object.values(t.transactions).map(tx);
  const accounts = [...new Set(txs.map((x) => x.account))];
  const wallets = m ? await walletsByAddress(accounts, m.address, m.state.certKey).catch(() => new Map<string, SftWallet>()) : new Map<string, SftWallet>();
  for (const [k, w] of wallets) if (!w.genuine) wallets.delete(k);
  return { root, txs, wallets, incomplete: t.is_incomplete };
}

/** Kind amounts as people read them (`decimals` from the contract). */
export function units(v: bigint, decimals: number, frac = 4): string {
  const neg = v < 0n;
  const a = neg ? -v : v;
  const base = 10n ** BigInt(decimals);
  const whole = (a / base).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  const f = decimals ? (a % base).toString().padStart(decimals, '0').slice(0, frac).replace(/0+$/, '') : '';
  return `${neg ? '−' : ''}${whole}${f ? `.${f}` : ''}`;
}
