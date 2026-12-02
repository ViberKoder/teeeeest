/**
 * TS wrappers for the Egg Multi-Jetton (see docs/MULTI_JETTON.md).
 */
import {
  Address, beginCell, Builder, Cell, Contract, contractAddress, ContractProvider,
  Dictionary, DictionaryKey, DictionaryValue, Sender, SendMode, toNano,
} from '@ton/core';
import { voucherToCell, RootVoucher } from './Voucher';
import { Key267 } from './AirdropTree';

export const MultiOps = {
  transfer: 0x8beb946e,
  internalTransfer: 0x0a5cb0d9,
  transferNotification: 0x6432adfb,
  transferBatch: 0x885563ea,
  internalBatch: 0x278b0d1b,
  burn: 0x036ae470,
  burnNotification: 0x4d2425cf,
  claim: 0xf05753fb,
  convert: 0x0c3f87cf,
  rollingClaim: 0xf51c6557,
  mint: 0x55200a15,
  registerKind: 0xe393311e,
  setRecipe: 0xf6f47b11,
  updateMerkleRoot: 0x9b0b2bea,
  updateSigner: 0x5a3e7b36,
  pause: 0x3c14d9e1,
  unpause: 0x9f3b8a5d,
} as const;

export const MultiErrors = {
  unauthorized: 73, paused: 74, notOwner: 705, notEnoughTon: 706, notEnoughJetton: 707,
  notValidWallet: 708, wrongOp: 709, maxSupplyExceeded: 808,
  unknownKind: 820, kindExists: 821, soulbound: 822, badRecipe: 823, recipeDisabled: 824,
  supplyUnderflow: 825, badAmount: 826,
} as const;

/** Kind ids with bit 31 set are soulbound (non-transferable). */
export const SOULBOUND = 0x80000000;
export const KIND_FLAG_BURNABLE = 1; // informational flag, stored on master

const CoinsVal: DictionaryValue<bigint> = {
  serialize: (v, b) => { b.storeCoins(v); },
  parse: (s) => s.loadCoins(),
};
export const KindKey: DictionaryKey<number> = Dictionary.Keys.Uint(32) as any;
export function amountsDict(m: Record<number, bigint>): Dictionary<number, bigint> {
  const d = Dictionary.empty(Dictionary.Keys.Uint(32), CoinsVal);
  for (const [k, v] of Object.entries(m)) d.set(Number(k), v);
  return d;
}

// ---------------- airdrop tree (leaf = per-kind cumulative amounts) ----------------
export interface MultiLeaf { startFrom: number; expiredAt: number; amounts: Record<number, bigint> }
const LeafValue: DictionaryValue<MultiLeaf> = {
  serialize: (l, b) => {
    b.storeUint(l.startFrom, 48).storeUint(l.expiredAt, 48).storeDict(amountsDict(l.amounts));
  },
  parse: (s) => {
    const startFrom = s.loadUint(48), expiredAt = s.loadUint(48);
    const d = s.loadDict(Dictionary.Keys.Uint(32), CoinsVal);
    const amounts: Record<number, bigint> = {};
    for (const k of d.keys()) amounts[k] = d.get(k)!;
    return { startFrom, expiredAt, amounts };
  },
};

export class MultiAirdropTree {
  private dict = Dictionary.empty(Key267, LeafValue);
  set(a: Address, amounts: Record<number, bigint>, startFrom = 0, expiredAt = 2 ** 47 - 1) {
    this.dict.set(a, { startFrom, expiredAt, amounts });
  }
  toCell(): Cell { return beginCell().storeDictDirect(this.dict).endCell(); }
  root(): bigint { return BigInt('0x' + this.toCell().hash().toString('hex')); }
  generateProof(a: Address): Cell { return this.dict.generateMerkleProof([a]); }
}

export function buildMultiClaimPayload(p: { proof: Cell; voucher?: RootVoucher | null }): Cell {
  const b = beginCell().storeUint(MultiOps.rollingClaim, 32);
  if (p.voucher) b.storeUint(1, 1).storeRef(voucherToCell(p.voucher)); else b.storeUint(0, 1);
  return b.storeRef(p.proof).endCell();
}

// ---------------- master ----------------
export interface MultiMasterConfig {
  admin: Address; content: Cell; walletCode: Cell; signerPubkey: bigint;
  merkleRoot?: bigint; epoch?: number;
}
export function multiMasterConfigToCell(c: MultiMasterConfig): Cell {
  const rolling = beginCell().storeUint(c.merkleRoot ?? 0n, 256).storeUint(c.epoch ?? 0, 32)
    .storeUint(c.signerPubkey, 256).storeUint(0, 1).endCell();
  return beginCell().storeAddress(c.admin).storeRef(c.content).storeRef(c.walletCode)
    .storeRef(beginCell().storeMaybeRef(null).storeMaybeRef(null).endCell()).storeRef(rolling).endCell();
}

export class MultiJettonMaster implements Contract {
  constructor(readonly address: Address, readonly init?: { code: Cell; data: Cell }) {}
  static createFromConfig(c: MultiMasterConfig, code: Cell, workchain = 0) {
    const init = { code, data: multiMasterConfigToCell(c) };
    return new MultiJettonMaster(contractAddress(workchain, init), init);
  }
  private head(op: number, q = 0n): Builder { return beginCell().storeUint(op, 32).storeUint(q, 64); }
  private async send(p: ContractProvider, via: Sender, body: Cell, value = toNano('0.05')) {
    await p.internal(via, { value, sendMode: SendMode.PAY_GAS_SEPARATELY, body });
  }
  async sendDeploy(p: ContractProvider, via: Sender, value = toNano('0.1')) {
    await p.internal(via, { value, sendMode: SendMode.PAY_GAS_SEPARATELY, body: beginCell().endCell() });
  }
  sendRegisterKind(p: ContractProvider, via: Sender, kind: number, maxSupply: bigint, flags = 0, meta = beginCell().endCell()) {
    return this.send(p, via, this.head(MultiOps.registerKind).storeUint(kind, 32).storeCoins(maxSupply)
      .storeUint(flags, 8).storeRef(meta).endCell());
  }
  sendSetRecipe(p: ContractProvider, via: Sender, r: { id: number; inKind: number; inAmount: bigint; outKind: number; outAmount: bigint; enabled?: boolean }) {
    return this.send(p, via, this.head(MultiOps.setRecipe).storeUint(r.id, 32).storeUint(r.inKind, 32)
      .storeCoins(r.inAmount).storeUint(r.outKind, 32).storeCoins(r.outAmount)
      .storeUint(r.enabled === false ? 0 : 1, 1).endCell());
  }
  sendMint(p: ContractProvider, via: Sender, to: Address, kind: number, amount: bigint, ton = toNano('0.05')) {
    return this.send(p, via, this.head(MultiOps.mint).storeUint(kind, 32).storeCoins(amount)
      .storeAddress(to).storeCoins(ton).endCell(), ton + toNano('0.05'));
  }
  sendUpdateRoot(p: ContractProvider, via: Sender, root: bigint, epoch: number) {
    return this.send(p, via, this.head(MultiOps.updateMerkleRoot).storeUint(root, 256).storeUint(epoch, 32).endCell());
  }
  sendPause(p: ContractProvider, via: Sender, paused: boolean) {
    return this.send(p, via, this.head(paused ? MultiOps.pause : MultiOps.unpause).endCell());
  }
  async getWalletAddress(p: ContractProvider, owner: Address): Promise<Address> {
    const r = await p.get('get_wallet_address', [{ type: 'slice', cell: beginCell().storeAddress(owner).endCell() }]);
    return r.stack.readAddress();
  }
  async getKind(p: ContractProvider, kind: number) {
    const r = await p.get('get_kind', [{ type: 'int', value: BigInt(kind) }]);
    const supply = r.stack.readBigNumber(), max = r.stack.readBigNumber(), flags = r.stack.readNumber();
    r.stack.readCellOpt(); const found = r.stack.readBigNumber() !== 0n;
    return { supply, max, flags, found };
  }
  async getRecipe(p: ContractProvider, id: number) {
    const r = await p.get('get_recipe', [{ type: 'int', value: BigInt(id) }]);
    return { inKind: r.stack.readNumber(), inAmount: r.stack.readBigNumber(), outKind: r.stack.readNumber(),
      outAmount: r.stack.readBigNumber(), enabled: r.stack.readBigNumber() !== 0n, found: r.stack.readBigNumber() !== 0n };
  }
}

// ---------------- wallet ----------------
export class MultiJettonWallet implements Contract {
  constructor(readonly address: Address, readonly init?: { code: Cell; data: Cell }) {}
  static createFromAddress(a: Address) { return new MultiJettonWallet(a); }
  /** Wallet with its StateInit: lets a mintless user deploy the wallet with their first message. */
  static createFromConfig(c: { owner: Address; master: Address; code: Cell; signerPubkey: bigint }) {
    const rolling = beginCell().storeMaybeRef(null).storeUint(0, 256).storeUint(0, 32).storeUint(c.signerPubkey, 256).endCell();
    const data = beginCell().storeAddress(c.owner).storeAddress(c.master).storeRef(c.code)
      .storeMaybeRef(null).storeRef(rolling).endCell();
    const init = { code: c.code, data };
    return new MultiJettonWallet(contractAddress(0, init), init);
  }
  private async send(p: ContractProvider, via: Sender, body: Cell, value: bigint) {
    await p.internal(via, { value, sendMode: SendMode.PAY_GAS_SEPARATELY, body });
  }
  sendTransfer(p: ContractProvider, via: Sender, o: {
    kind: number; amount: bigint; to: Address; response?: Address; customPayload?: Cell | null;
    forwardTon?: bigint; forwardPayload?: Cell | null; value?: bigint; queryId?: bigint;
  }) {
    const b = beginCell().storeUint(MultiOps.transfer, 32).storeUint(o.queryId ?? 0n, 64)
      .storeUint(o.kind, 32).storeCoins(o.amount).storeAddress(o.to).storeAddress(o.response ?? via.address!)
      .storeMaybeRef(o.customPayload ?? null).storeCoins(o.forwardTon ?? 0n).storeMaybeRef(o.forwardPayload ?? null);
    return this.send(p, via, b.endCell(), o.value ?? toNano('0.2'));
  }
  sendTransferBatch(p: ContractProvider, via: Sender, o: {
    items: Record<number, bigint>; to: Address; response?: Address; customPayload?: Cell | null;
    forwardTon?: bigint; forwardPayload?: Cell | null; value?: bigint; queryId?: bigint;
  }) {
    const b = beginCell().storeUint(MultiOps.transferBatch, 32).storeUint(o.queryId ?? 0n, 64)
      .storeDict(amountsDict(o.items)).storeAddress(o.to).storeAddress(o.response ?? via.address!)
      .storeMaybeRef(o.customPayload ?? null).storeCoins(o.forwardTon ?? 0n).storeMaybeRef(o.forwardPayload ?? null);
    return this.send(p, via, b.endCell(), o.value ?? toNano('0.3'));
  }
  sendBurn(p: ContractProvider, via: Sender, kind: number, amount: bigint, value = toNano('0.1')) {
    return this.send(p, via, beginCell().storeUint(MultiOps.burn, 32).storeUint(0, 64).storeUint(kind, 32)
      .storeCoins(amount).storeAddress(via.address!).endCell(), value);
  }
  sendClaim(p: ContractProvider, via: Sender, payload: Cell, value = toNano('0.15')) {
    // standalone claim body: query_id, then the payload fields (op already inside payload -> strip)
    const s = payload.beginParse(); s.loadUint(32);
    const b = beginCell().storeUint(MultiOps.claim, 32).storeUint(0, 64).storeSlice(s)
      .storeAddress(via.address!);
    return this.send(p, via, b.endCell(), value);
  }
  sendConvert(p: ContractProvider, via: Sender, o: { recipeId: number; times: number; customPayload?: Cell | null; value?: bigint }) {
    return this.send(p, via, beginCell().storeUint(MultiOps.convert, 32).storeUint(0, 64)
      .storeUint(o.recipeId, 32).storeUint(o.times, 32).storeAddress(via.address!)
      .storeMaybeRef(o.customPayload ?? null).endCell(), o.value ?? toNano('0.2'));
  }
  async getBalance(p: ContractProvider, kind: number): Promise<bigint> {
    const r = await p.get('get_kind_balance', [{ type: 'int', value: BigInt(kind) }]);
    return r.stack.readBigNumber();
  }
  async getClaimed(p: ContractProvider, kind: number): Promise<bigint> {
    const r = await p.get('get_claimed', [{ type: 'int', value: BigInt(kind) }]);
    return r.stack.readBigNumber();
  }
}
