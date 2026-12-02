// Readers for the Egg SFT-Jetton (multi-jetton/) as it appears on the chain: every message body the minter and the wallets send or
// accept, and the wallet's own storage. Public explorers (Tonviewer, TonAPI) do not know this standard, so the Egg explorer decodes it
// itself. Field order follows multi-jetton/contracts/messages.tolk and storage.tolk exactly.
import { Address, Cell, Dictionary, Slice } from '@ton/core';
import { multiWalletStateInit, parseMultiMetadata, SOULBOUND_BIT } from './multi';

/** Every opcode of the standard, with a short human name. */
export const SFT_OPS: Record<number, string> = {
  0x8beb946e: 'transfer',
  0x885563ea: 'transfer_batch',
  0x036ae470: 'burn',
  0x0c3f87cf: 'convert',
  0x0a5cb0d9: 'internal_transfer',
  0x6432adfb: 'transfer_notification',
  0xd53276db: 'excesses',
  0x4d2425cf: 'burn_notification',
  0x9134b77c: 'convert_request',
  0x753db1f3: 'convert_apply',
  0x45a711e0: 'convert_revert',
  0x2c76b973: 'provide_wallet_address',
  0xd1735400: 'take_wallet_address',
  0xe393311e: 'register_kind',
  0xf6f47b11: 'set_recipe',
  0x1c0de001: 'set_convert_enabled',
  0x55200a15: 'mint_kind',
  0x6501f354: 'change_admin',
  0xfb88e119: 'claim_admin',
  0x7431f221: 'drop_admin',
  0xcb862902: 'change_metadata',
  0x1c0de002: 'withdraw_excess',
  0xd372158c: 'top_up',
  0x5c1a1001: 'claim_reserve',
  0x5c1a1002: 'claim_grant',
};

export type SftMsg =
  | { op: 'transfer'; queryId: bigint; kindId: number; amount: bigint; to: Address; excessesTo: Address | null; withClaim: boolean; forwardTon: bigint; comment: string | null }
  | { op: 'transfer_batch'; queryId: bigint; items: Map<number, bigint>; to: Address; excessesTo: Address | null; withClaim: boolean; forwardTon: bigint; comment: string | null }
  | { op: 'burn'; queryId: bigint; kindId: number; amount: bigint; excessesTo: Address | null; withClaim: boolean }
  | { op: 'convert'; queryId: bigint; recipeId: number; times: number; withClaim: boolean }
  | { op: 'internal_transfer'; queryId: bigint; kindId: number; amount: bigint; from: Address | null; excessesTo: Address | null; forwardTon: bigint; comment: string | null }
  | { op: 'transfer_notification'; queryId: bigint; kindId: number; amount: bigint; from: Address | null; comment: string | null }
  | { op: 'excesses'; queryId: bigint }
  | { op: 'burn_notification'; queryId: bigint; kindId: number; amount: bigint; owner: Address }
  | { op: 'convert_request'; queryId: bigint; recipeId: number; times: number; owner: Address }
  | { op: 'convert_apply'; queryId: bigint; inKind: number; inAmount: bigint; outKind: number; outAmount: bigint }
  | { op: 'convert_revert'; queryId: bigint; inKind: number; inAmount: bigint; outKind: number; outAmount: bigint; owner: Address }
  | { op: 'register_kind'; queryId: bigint; kindId: number; maxSupply: bigint; decimals: number; meta: ReturnType<typeof parseMultiMetadata> }
  | { op: 'mint_kind'; queryId: bigint; kindId: number; amount: bigint; to: Address }
  | { op: 'claim_reserve'; queryId: bigint; owner: Address; deltas: Map<number, bigint> }
  | { op: 'claim_grant'; queryId: bigint; granted: Map<number, bigint> }
  | { op: 'change_metadata'; queryId: bigint; meta: ReturnType<typeof parseMultiMetadata> }
  | { op: 'change_admin'; queryId: bigint; next: Address }
  | { op: 'other'; name: string; opcode: number };

const kindMap = (s: Slice) => {
  const out = new Map<number, bigint>();
  const d = s.loadDict(Dictionary.Keys.Uint(32), Dictionary.Values.BigVarUint(4));
  for (const [k, v] of d) out.set(k, v);
  return out;
};

/** A TL-B `(Either Cell ^Cell)` forward payload; returns the text comment when it is one (op 0). */
function forwardComment(s: Slice): string | null {
  try {
    if (s.remainingBits === 0 && s.remainingRefs === 0) return null;
    const p = s.loadBit() ? s.loadRef().beginParse() : s;
    if (p.remainingBits < 32 || p.loadUint(32) !== 0) return null;
    return p.loadStringTail();
  } catch {
    return null;
  }
}

/** Decodes one message body of the standard. `null` = not an SFT message (or a malformed one). */
export function decodeSftBody(body: Cell | null | undefined): SftMsg | null {
  if (!body) return null;
  try {
    const s = body.beginParse();
    if (s.remainingBits < 32) return null;
    const opcode = s.loadUint(32);
    const name = SFT_OPS[opcode];
    if (!name) return null;
    if (name === 'top_up' || name === 'claim_admin' || name === 'drop_admin') return { op: 'other', name, opcode };
    const queryId = s.loadUintBig(64);
    switch (name) {
      case 'transfer': {
        const kindId = s.loadUint(32), amount = s.loadCoins(), to = s.loadAddress(), excessesTo = s.loadMaybeAddress();
        const withClaim = s.loadMaybeRef() !== null;
        const forwardTon = s.loadCoins();
        return { op: name, queryId, kindId, amount, to, excessesTo, withClaim, forwardTon, comment: forwardComment(s) };
      }
      case 'transfer_batch': {
        const items = kindMap(s), to = s.loadAddress(), excessesTo = s.loadMaybeAddress();
        const withClaim = s.loadMaybeRef() !== null;
        const forwardTon = s.loadCoins();
        return { op: name, queryId, items, to, excessesTo, withClaim, forwardTon, comment: forwardComment(s) };
      }
      case 'burn': {
        const kindId = s.loadUint(32), amount = s.loadCoins(), excessesTo = s.loadMaybeAddress();
        return { op: name, queryId, kindId, amount, excessesTo, withClaim: s.loadMaybeRef() !== null };
      }
      case 'convert': {
        const recipeId = s.loadUint(32), times = s.loadUint(32);
        s.loadMaybeAddress();
        return { op: name, queryId, recipeId, times, withClaim: s.loadMaybeRef() !== null };
      }
      case 'internal_transfer': {
        const kindId = s.loadUint(32), amount = s.loadCoins(), from = s.loadMaybeAddress(), excessesTo = s.loadMaybeAddress();
        const forwardTon = s.loadCoins();
        return { op: name, queryId, kindId, amount, from, excessesTo, forwardTon, comment: forwardComment(s) };
      }
      case 'transfer_notification': {
        const kindId = s.loadUint(32), amount = s.loadCoins(), from = s.loadMaybeAddress();
        return { op: name, queryId, kindId, amount, from, comment: forwardComment(s) };
      }
      case 'excesses':
        return { op: name, queryId };
      case 'burn_notification':
        return { op: name, queryId, kindId: s.loadUint(32), amount: s.loadCoins(), owner: s.loadAddress() };
      case 'convert_request':
        return { op: name, queryId, recipeId: s.loadUint(32), times: s.loadUint(32), owner: s.loadAddress() };
      case 'convert_apply':
        return { op: name, queryId, inKind: s.loadUint(32), inAmount: s.loadCoins(), outKind: s.loadUint(32), outAmount: s.loadCoins() };
      case 'convert_revert': {
        const inKind = s.loadUint(32), inAmount = s.loadCoins(), outKind = s.loadUint(32), outAmount = s.loadCoins();
        s.loadCoins();
        return { op: name, queryId, inKind, inAmount, outKind, outAmount, owner: s.loadAddress() };
      }
      case 'register_kind':
        return { op: name, queryId, kindId: s.loadUint(32), maxSupply: s.loadCoins(), decimals: s.loadUint(8), meta: parseMultiMetadata(s.loadRef()) };
      case 'mint_kind':
        return { op: name, queryId, kindId: s.loadUint(32), amount: s.loadCoins(), to: s.loadAddress() };
      case 'claim_reserve':
        return { op: name, queryId, owner: s.loadAddress(), deltas: kindMap(s) };
      case 'claim_grant':
        return { op: name, queryId, granted: kindMap(s) };
      case 'change_metadata':
        return { op: name, queryId, meta: parseMultiMetadata(s.loadRef()) };
      case 'change_admin':
        return { op: name, queryId, next: s.loadAddress() };
      default:
        return { op: 'other', name, opcode };
    }
  } catch {
    return null;
  }
}

/** A player's SFT wallet as its storage says (WalletStorage). */
export interface SftWalletState {
  owner: Address;
  minter: Address;
  certKey: string;
  balances: Map<number, bigint>;
  claimed: Map<number, bigint>;
  epoch: number;
}

export function parseSftWalletData(data: Cell): SftWalletState {
  const s = data.beginParse();
  const owner = s.loadAddress(), minter = s.loadAddress();
  const certKey = s.loadBuffer(32).toString('hex');
  const balances = kindMap(s);
  const c = s.loadRef().beginParse();
  const claimed = kindMap(c);
  c.loadUintBig(256);
  return { owner, minter, certKey, balances, claimed, epoch: c.loadUint(32) };
}

/**
 * A wallet is genuine only if its address is the one the minter would compute for its owner (same code, same minter, same cold key):
 * anyone can deploy a contract with look-alike storage, but not at that address.
 */
export function isGenuineSftWallet(address: Address, st: SftWalletState, minter: Address, certKey: string): boolean {
  if (!st.minter.equals(minter) || st.certKey !== certKey) return false;
  return multiWalletStateInit(st.owner, minter, Buffer.from(certKey, 'hex')).address.equals(address);
}

export const isSoulbound = (kindId: number) => (kindId & SOULBOUND_BIT) !== 0;
