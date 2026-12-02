import { Address, beginCell, Cell } from '@ton/core';
import { multiTransferBody, multiWalletStateInit, MULTI_CLAIM_TRANSFER_TON, MULTI_TRANSFER_TON, parseMultiBalances, commentPayload } from '@egg/sdk';
import { api, SftReply } from '../api/server';
import { ton } from './client';
import type { OutMessage } from '../provider/types';

/** The player's SFT wallet: rare eggs as on-chain balances, kind by kind (multi-jetton/). */
export interface SftState {
  reply: SftReply;
  minter: Address;
  wallet: Address;
  init: ReturnType<typeof multiWalletStateInit>['init'];
  deployed: boolean;
  /** on-chain balance per kind */
  balances: Map<number, bigint>;
  /** signed for this wallet but not credited on-chain yet, per kind */
  unclaimed: Map<number, bigint>;
}

const store = {
  get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
};

/**
 * The wallet address is derived locally from the bundled wallet code and the minter's cold key, and checked once against the
 * minter's own get_wallet_address before a StateInit is ever attached.
 */
async function walletOf(minter: Address, owner: Address, certKey: string) {
  const derived = multiWalletStateInit(owner, minter, Buffer.from(certKey, 'hex'));
  const key = `egg.sftw.v1:${minter.toRawString()}:${owner.toRawString()}`;
  if (store.get(key) === derived.address.toRawString()) return derived;
  const r = await ton().runMethod(minter, 'get_wallet_address', [{ type: 'slice', cell: beginCell().storeAddress(owner).endCell() }]);
  if (!r.stack.readAddress().equals(derived.address)) throw new Error('wallet address mismatch');
  store.set(key, derived.address.toRawString());
  return derived;
}

export async function readSft(owner: Address): Promise<SftState | null> {
  const reply = await api.sft();
  if (!reply.minter || !reply.certKey) return null;
  const minter = Address.parseRaw(reply.minter);
  const { init, address: wallet } = await walletOf(minter, owner, reply.certKey);
  const state = await ton().getContractState(wallet).catch(() => null);
  const deployed = state?.state === 'active';
  const balances = new Map<number, bigint>();
  const claimed = new Map<number, bigint>();
  if (deployed) {
    const d = await ton().runMethod(wallet, 'get_wallet_data');
    d.stack.readAddress();
    d.stack.readAddress();
    for (const [k, v] of parseMultiBalances(d.stack.readCellOpt())) balances.set(k, v);
    for (const k of Object.keys(reply.claim?.amounts ?? {})) {
      const r = await ton().runMethod(wallet, 'get_claimed', [{ type: 'int', value: BigInt(k) }]);
      claimed.set(Number(k), r.stack.readBigNumber());
    }
  }
  const unclaimed = new Map<number, bigint>();
  for (const [k, v] of Object.entries(reply.claim?.amounts ?? {})) {
    const d = BigInt(v) - (claimed.get(Number(k)) ?? 0n);
    if (d > 0n) unclaimed.set(Number(k), d);
  }
  return { reply, minter, wallet, init, deployed, balances, unclaimed };
}

/** What can leave in one request: the on-chain balance plus what the attached claim credits first. */
export const spendable = (s: SftState, kind: number) => (s.balances.get(kind) ?? 0n) + (s.unclaimed.get(kind) ?? 0n);

/**
 * One kind to one address. When something signed is not credited yet, the claim rides along (customPayload) and the contract
 * credits it before the transfer, in the same request.
 */
export function sftTransfer(p: { s: SftState; owner: Address; kind: number; amount: bigint; to: Address; comment?: string; forwardTon?: bigint }): OutMessage[] {
  const claim = p.s.unclaimed.size > 0 && p.s.reply.claim ? Cell.fromBase64(p.s.reply.claim.payload) : null;
  // a wallet prepared for a @username gets a little TON along, so its owner can take it over on the first visit
  const forwardTon = p.forwardTon ?? (p.comment ? 10_000_000n : 0n);
  return [{
    to: p.s.wallet,
    value: (claim ? MULTI_CLAIM_TRANSFER_TON : MULTI_TRANSFER_TON) + forwardTon,
    bounce: p.s.deployed,
    init: p.s.deployed ? undefined : p.s.init,
    body: multiTransferBody({
      kindId: p.kind, amount: p.amount, to: p.to, excessesTo: p.owner, customPayload: claim,
      forwardTon, forwardPayload: p.comment ? commentPayload(p.comment) : null,
    }),
  }];
}

/** "Get tokens": everything signed lands in the wallet, through a transfer of one unit of a kind to yourself. */
export function sftClaim(s: SftState, owner: Address): OutMessage[] {
  const [kind] = [...s.unclaimed.entries()].sort((a, b) => (a[1] > b[1] ? -1 : 1))[0] ?? [];
  if (kind === undefined) throw new Error('already-claimed');
  return sftTransfer({ s, owner, kind, amount: 1n, to: owner });
}

export const TON_FOR_CLAIM = MULTI_CLAIM_TRANSFER_TON;
export const TON_FOR_TRANSFER = MULTI_TRANSFER_TON;
