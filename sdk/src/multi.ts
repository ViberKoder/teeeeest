// Egg SFT-Jetton (multi-jetton/: one minter, many token kinds): message bodies for the admin operations, the minter's StateInit,
// readers of its get-methods and the hot-key certificate. Field order follows multi-jetton/contracts/messages.tolk exactly
// (Tolk serializes a struct as: 32-bit opcode, then the fields in order). Checked against the compiled contract in tests/multi.test.ts.
import { Address, beginCell, Cell, contractAddress, Dictionary, StateInit, TupleItem, TupleReader } from '@ton/core';
import { sha256_sync, sign, signVerify } from '@ton/crypto';
import { MULTI_MINTER_CODE, MULTI_WALLET_CODE } from './multiArtifacts';

export const MultiOp = {
  registerKind: 0xe393311e,
  setRecipe: 0xf6f47b11,
  setConvertEnabled: 0x1c0de001,
  mintKind: 0x55200a15,
  changeAdmin: 0x6501f354,
  claimAdmin: 0xfb88e119,
  dropAdmin: 0x7431f221,
  changeMetadata: 0xcb862902,
  withdrawExcess: 0x1c0de002,
  topUp: 0xd372158c,
} as const;

/** Error codes of multi-jetton/contracts/errors.tolk, for readable failures in the panel. */
export const MultiErr: Record<number, string> = {
  7: 'admin dropped (no admin operation is possible)',
  48: 'not enough TON attached',
  73: 'sender is not the admin',
  80: 'unknown kind',
  81: 'kind already registered',
  83: 'bad recipe',
  85: 'bad amount',
  86: 'too many kinds (48)',
  88: 'max supply exceeded',
  89: 'decimals above 18',
  333: 'recipient must be in the basechain',
};

/** The game's kinds (ids are fixed in the contract's tests and in the backend). Bit 31 set = soulbound. */
export const KIND = { EGG: 1, GOLD: 2, DIAMOND: 3, COCOON: 4 } as const;
export const SOULBOUND_BIT = 0x80000000;
export const MAX_KINDS = 48;

export const multiMinterCode = (): Cell => Cell.fromBase64(MULTI_MINTER_CODE);
export const multiWalletCode = (): Cell => Cell.fromBase64(MULTI_WALLET_CODE);

const q = (b: ReturnType<typeof beginCell>, op: number, queryId = 0n) => b.storeUint(op, 32).storeUint(queryId, 64);

// ---------------------------------------------------------------- deploy

export interface MultiMinterInit {
  admin: Address;
  /** public key of the COLD key that certifies hot signing keys; part of every wallet address, can never change */
  certKey: Buffer;
  metadata: Cell;
}

/** MinterStorage of a fresh minter: no next admin, no kinds, no recipes, conversions off. */
export function multiMinterData(p: MultiMinterInit): Cell {
  if (p.certKey.length !== 32) throw new Error('certKey must be 32 bytes');
  return beginCell()
    .storeAddress(p.admin)
    .storeUint(0, 2) // nextAdminAddress: null (addr_none)
    .storeBuffer(p.certKey)
    .storeRef(p.metadata)
    .storeUint(0, 8) // kindsCount
    .storeBit(false) // convertEnabled
    .storeBit(false) // kinds: empty map
    .storeBit(false) // recipes: empty map
    .endCell();
}

export function multiMinterStateInit(p: MultiMinterInit): { init: StateInit; address: Address } {
  const init = { code: multiMinterCode(), data: multiMinterData(p) };
  return { init, address: contractAddress(0, init) };
}

// ---------------------------------------------------------------- admin bodies

export const multiTopUpBody = (): Cell => beginCell().storeUint(MultiOp.topUp, 32).endCell();

export const registerKindBody = (p: { kindId: number; maxSupply: bigint; decimals: number; meta: Cell; queryId?: bigint }): Cell =>
  q(beginCell(), MultiOp.registerKind, p.queryId).storeUint(p.kindId, 32).storeCoins(p.maxSupply).storeUint(p.decimals, 8).storeRef(p.meta).endCell();

export const setRecipeBody = (p: { recipeId: number; inKind: number; inAmount: bigint; outKind: number; outAmount: bigint; enabled: boolean; queryId?: bigint }): Cell =>
  q(beginCell(), MultiOp.setRecipe, p.queryId)
    .storeUint(p.recipeId, 32).storeUint(p.inKind, 32).storeCoins(p.inAmount).storeUint(p.outKind, 32).storeCoins(p.outAmount).storeBit(p.enabled)
    .endCell();

export const setConvertEnabledBody = (enabled: boolean, queryId = 0n): Cell => q(beginCell(), MultiOp.setConvertEnabled, queryId).storeBit(enabled).endCell();

/** `tonAmount` goes with the minted tokens to the recipient's wallet (deploys it); excess returns to the admin. */
export const mintKindBody = (p: { kindId: number; amount: bigint; to: Address; tonAmount: bigint; forwardTonAmount?: bigint; queryId?: bigint }): Cell =>
  q(beginCell(), MultiOp.mintKind, p.queryId)
    .storeUint(p.kindId, 32).storeCoins(p.amount).storeAddress(p.to).storeCoins(p.tonAmount).storeCoins(p.forwardTonAmount ?? 0n)
    .endCell();

export const changeMinterAdminBody = (next: Address, queryId = 0n): Cell => q(beginCell(), MultiOp.changeAdmin, queryId).storeAddress(next).endCell();
export const claimMinterAdminBody = (queryId = 0n): Cell => q(beginCell(), MultiOp.claimAdmin, queryId).endCell();
/** IRREVERSIBLE: the minter loses its admin for good (no new kinds, mints, recipes, metadata or withdrawals ever again). */
export const dropMinterAdminBody = (queryId = 0n): Cell => q(beginCell(), MultiOp.dropAdmin, queryId).endCell();
export const changeMinterMetadataBody = (metadata: Cell, queryId = 0n): Cell => q(beginCell(), MultiOp.changeMetadata, queryId).storeRef(metadata).endCell();
/** The minter always keeps 0.1 TON. */
export const withdrawExcessBody = (amount: bigint, queryId = 0n): Cell => q(beginCell(), MultiOp.withdrawExcess, queryId).storeCoins(amount).endCell();

/** TON to attach to each admin message (the minter keeps what is left; mint excess returns to the admin). */
export const MULTI_ADMIN_VALUE = 50_000_000n; // 0.05 TON
export const MULTI_MINT_TON = 100_000_000n; // 0.1 TON travels with minted tokens
export const MULTI_DEPLOY_VALUE = 300_000_000n; // 0.3 TON: deploy + a reserve for storage

// ---------------------------------------------------------------- metadata (TEP-64 on-chain dict)

const META_KEYS = ['name', 'symbol', 'decimals', 'description', 'image', 'uri', 'emoji', 'rarity'] as const;
export type MetaKey = (typeof META_KEYS)[number];
const keyOf = (k: string) => BigInt('0x' + sha256_sync(k).toString('hex'));

/** On-chain metadata (TEP-64, snake strings). Used for the minter itself and for each kind's `meta`. */
export function multiMetadata(m: Partial<Record<MetaKey, string>>): Cell {
  const dict = Dictionary.empty(Dictionary.Keys.BigUint(256), Dictionary.Values.Cell());
  for (const k of META_KEYS) {
    const v = m[k];
    if (v) dict.set(keyOf(k), beginCell().storeUint(0, 8).storeStringTail(v).endCell());
  }
  return beginCell().storeUint(0, 8).storeDict(dict).endCell();
}

/** Reads back what multiMetadata wrote; an empty or foreign cell gives {}. */
export function parseMultiMetadata(c: Cell | null | undefined): Partial<Record<MetaKey, string>> {
  if (!c) return {};
  try {
    const s = c.beginParse();
    if (s.remainingBits < 9 || s.loadUint(8) !== 0) return {};
    const dict = s.loadDict(Dictionary.Keys.BigUint(256), Dictionary.Values.Cell());
    const out: Partial<Record<MetaKey, string>> = {};
    for (const k of META_KEYS) {
      const v = dict.get(keyOf(k));
      if (!v) continue;
      const vs = v.beginParse();
      vs.loadUint(8);
      out[k] = vs.loadStringTail();
    }
    return out;
  } catch {
    return {};
  }
}

// ---------------------------------------------------------------- hot-key certificate

/** What the cold key signs: hash(signerKey u256, validUntil u32, minter address) — as claim.tolk computes it. */
export const certHash = (signerKey: Buffer, validUntil: number, minter: Address): Buffer =>
  beginCell().storeBuffer(signerKey, 32).storeUint(validUntil, 32).storeAddress(minter).endCell().hash();

export interface HotKeyCert { signerKey: string; validUntil: number; signature: string }

/** Signs a certificate with the cold key's 64-byte secret. Run it offline / in the browser: the secret must never reach a server. */
export function signCert(coldSecret: Buffer, signerKey: Buffer, validUntil: number, minter: Address): HotKeyCert {
  return { signerKey: signerKey.toString('hex'), validUntil, signature: sign(certHash(signerKey, validUntil, minter), coldSecret).toString('hex') };
}

export const verifyCert = (c: HotKeyCert, certKey: Buffer, minter: Address): boolean => {
  try {
    return signVerify(certHash(Buffer.from(c.signerKey, 'hex'), c.validUntil, minter), Buffer.from(c.signature, 'hex'), certKey);
  } catch {
    return false;
  }
};

/** The Cert cell carried inside every voucher. */
export const certCell = (c: HotKeyCert): Cell =>
  beginCell().storeBuffer(Buffer.from(c.signerKey, 'hex'), 32).storeUint(c.validUntil, 32).storeBuffer(Buffer.from(c.signature, 'hex'), 64).endCell();

// ---------------------------------------------------------------- player wallet

export const MultiWalletOp = {
  transfer: 0x8beb946e,
  transferBatch: 0x885563ea,
  burn: 0x036ae470,
  internalTransfer: 0x0a5cb0d9,
  notification: 0x6432adfb,
  excesses: 0xd53276db,
  claimPayload: 0xf51c6557,
} as const;

/** Wallets live in their owner's shard: the first SHARD_DEPTH bits of a wallet address are the owner's (sharding.tolk). */
export const MULTI_SHARD_DEPTH = 8;

/** WalletStorage of a fresh wallet: no balances, an empty claim state. */
export function multiWalletData(owner: Address, minter: Address, certKey: Buffer): Cell {
  const claim = beginCell().storeBit(false).storeUint(0, 256).storeUint(0, 32).storeUint(0, 64).endCell();
  return beginCell().storeAddress(owner).storeAddress(minter).storeBuffer(certKey, 32).storeBit(false).storeRef(claim).endCell();
}

/** The StateInit (with fixed_prefix_length) and the address of a player's SFT wallet — what the minter's get_wallet_address returns. */
export function multiWalletStateInit(owner: Address, minter: Address, certKey: Buffer, code: Cell = multiWalletCode()): { init: StateInit; address: Address } {
  const init: StateInit = { splitDepth: MULTI_SHARD_DEPTH, code, data: multiWalletData(owner, minter, certKey) };
  const hash = Buffer.from(contractAddress(0, init).hash);
  const mask = 0xff << (8 - MULTI_SHARD_DEPTH) & 0xff;
  hash[0] = (owner.hash[0] & mask) | (hash[0] & ~mask & 0xff);
  return { init, address: new Address(0, hash) };
}

/** forward payload as TL-B (Either Cell ^Cell): a comment goes inline when it fits, otherwise in a ref */
function storeForward(b: ReturnType<typeof beginCell>, payload: Cell | null | undefined) {
  if (!payload) return b.storeBit(false);
  if (payload.bits.length <= 500 && payload.refs.length === 0) return b.storeBit(false).storeSlice(payload.beginParse());
  return b.storeBit(true).storeRef(payload);
}

/** AskToTransfer: one kind to one recipient; `customPayload` (a ClaimPayload) claims everything new inside the same transfer. */
export const multiTransferBody = (p: {
  kindId: number; amount: bigint; to: Address; excessesTo: Address | null; customPayload?: Cell | null; forwardTon?: bigint; forwardPayload?: Cell | null; queryId?: bigint;
}): Cell => {
  const b = q(beginCell(), MultiWalletOp.transfer, p.queryId).storeUint(p.kindId, 32).storeCoins(p.amount).storeAddress(p.to).storeAddress(p.excessesTo)
    .storeMaybeRef(p.customPayload ?? null).storeCoins(p.forwardTon ?? 0n);
  return storeForward(b, p.forwardPayload).endCell();
};

/** AskToTransferBatch: several kinds to one recipient in one message. */
export const multiTransferBatchBody = (p: {
  items: { kindId: number; amount: bigint }[]; to: Address; excessesTo: Address | null; customPayload?: Cell | null; forwardTon?: bigint; forwardPayload?: Cell | null; queryId?: bigint;
}): Cell => {
  const items = Dictionary.empty(Dictionary.Keys.Uint(32), Dictionary.Values.BigVarUint(4));
  for (const it of p.items) items.set(it.kindId, it.amount);
  const b = q(beginCell(), MultiWalletOp.transferBatch, p.queryId).storeDict(items).storeAddress(p.to).storeAddress(p.excessesTo)
    .storeMaybeRef(p.customPayload ?? null).storeCoins(p.forwardTon ?? 0n);
  return storeForward(b, p.forwardPayload).endCell();
};

/** TON to attach: a plain transfer, and a transfer that first claims (minter round trip). The rest comes back as excesses. */
export const MULTI_TRANSFER_TON = 50_000_000n; // 0.05 (a plain transfer costs about 0.015)
export const MULTI_CLAIM_TRANSFER_TON = 100_000_000n; // 0.1 (claim + transfer costs about 0.02; the sandbox accepts 0.05)
export const multiForwardTon = (comment: boolean) => (comment ? 10_000_000n : 0n);

/** Balances of a player's SFT wallet by kind (get_wallet_data). */
export function parseMultiBalances(c: Cell | null): Map<number, bigint> {
  const out = new Map<number, bigint>();
  if (!c) return out;
  const d = Dictionary.loadDirect(Dictionary.Keys.Uint(32), Dictionary.Values.BigVarUint(4), c);
  for (const [k, v] of d) out.set(k, v);
  return out;
}

// ---------------------------------------------------------------- readers

/** Runs a get-method of the minter (sandbox, toncenter, ...) and returns its stack. */
export type GetRunner = (method: string, args?: TupleItem[]) => Promise<TupleReader>;

export interface MultiMinterState {
  admin: Address | null;
  nextAdmin: Address | null;
  certKey: string;
  metadata: Partial<Record<MetaKey, string>>;
  kindsCount: number;
  convertEnabled: boolean;
}
export interface MultiKind {
  id: number;
  totalSupply: bigint;
  maxSupply: bigint; // 0 = unlimited
  decimals: number;
  meta: Partial<Record<MetaKey, string>>;
  soulbound: boolean;
}
export interface MultiRecipe { id: number; inKind: number; inAmount: bigint; outKind: number; outAmount: bigint; enabled: boolean }

export async function readMultiMinter(run: GetRunner): Promise<MultiMinterState> {
  const [d, n] = await Promise.all([run('get_minter_data'), run('get_next_admin_address')]);
  const admin = d.readAddressOpt();
  const certKey = d.readBigNumber().toString(16).padStart(64, '0');
  const metadata = parseMultiMetadata(d.readCellOpt());
  const kindsCount = d.readNumber();
  const convertEnabled = d.readBigNumber() !== 0n;
  return { admin, nextAdmin: n.readAddressOpt(), certKey, metadata, kindsCount, convertEnabled };
}

export async function readMultiKind(run: GetRunner, id: number): Promise<MultiKind | null> {
  const r = await run('get_kind', [{ type: 'int', value: BigInt(id) }]);
  if (r.readBigNumber() === 0n) return null;
  const totalSupply = r.readBigNumber(), maxSupply = r.readBigNumber(), decimals = r.readNumber();
  return { id, totalSupply, maxSupply, decimals, meta: parseMultiMetadata(r.readCellOpt()), soulbound: (id & SOULBOUND_BIT) !== 0 };
}

export async function readMultiRecipe(run: GetRunner, id: number): Promise<MultiRecipe | null> {
  const r = await run('get_recipe', [{ type: 'int', value: BigInt(id) }]);
  if (r.readBigNumber() === 0n) return null;
  return { id, inKind: r.readNumber(), inAmount: r.readBigNumber(), outKind: r.readNumber(), outAmount: r.readBigNumber(), enabled: r.readBigNumber() !== 0n };
}

export async function readMultiWalletAddress(run: GetRunner, owner: Address): Promise<Address> {
  const r = await run('get_wallet_address', [{ type: 'slice', cell: beginCell().storeAddress(owner).endCell() }]);
  return r.readAddress();
}
