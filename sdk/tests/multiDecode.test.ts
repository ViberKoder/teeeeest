import { Address, Cell } from '@ton/core';
import { describe, expect, it } from 'vitest';
import { decodeSftBody, isGenuineSftWallet, parseSftWalletData } from '../src';
import trace from './fixtures/sft-golden-transfer-trace.json';
import states from './fixtures/sft-wallet-states.json';

// mainnet: the SFT minter and the golden-egg transfer c2ce1ca0… (claim + transfer in one request)
const MINTER = Address.parse('EQAJwWpo7WHkjS3_OxbvixmI73Rrq-MT5UUjev_M7LZgTI8w');
const CERT = 'ac47769b86ce3a006cd549b31543c5737bf7cea67d7a44c46ddaa38eb7d0532c';
const body = (b: string | null | undefined) => (b ? Cell.fromBase64(b) : null);
const txs = Object.values(trace.transactions);

describe('SFT decoder on a real mainnet trace', () => {
  it('reads every step of claim + transfer', () => {
    const ops = txs.sort((a, b) => Number(BigInt(a.lt) - BigInt(b.lt))).map((t) => decodeSftBody(body(t.in_msg?.body))?.op ?? null);
    expect(ops).toEqual([null, 'transfer', 'claim_reserve', 'claim_grant', 'transfer', 'internal_transfer', 'excesses']);
  });

  it('decodes the golden egg transfer and the claim', () => {
    const user = Address.parseRaw(txs.find((t) => t.in_msg?.source === null)!.account);
    const first = txs.find((t) => t.in_msg?.opcode === '0x8beb946e' && t.in_msg.source === user.toRawString().toUpperCase())!;
    const tr = decodeSftBody(body(first.in_msg!.body));
    expect(tr?.op).toBe('transfer');
    if (tr?.op !== 'transfer') return;
    expect(tr.kindId).toBe(2);
    expect(tr.withClaim).toBe(true);
    const reserve = decodeSftBody(body(txs.find((t) => t.in_msg?.opcode === '0x5c1a1001')!.in_msg!.body));
    expect(reserve?.op).toBe('claim_reserve');
    if (reserve?.op === 'claim_reserve') {
      expect(reserve.owner.equals(user)).toBe(true);
      expect(reserve.deltas.get(2)).toBe(2_000_000_000n);
    }
    const it = decodeSftBody(body(txs.find((t) => t.in_msg?.opcode === '0x0a5cb0d9')!.in_msg!.body));
    expect(it?.op).toBe('internal_transfer');
    if (it?.op === 'internal_transfer') { expect(it.kindId).toBe(2); expect(it.from?.equals(user)).toBe(true); expect(it.amount).toBe(tr.amount); }
  });

  it('parses wallet storage and checks the wallet is genuine', () => {
    for (const [addr, boc] of Object.entries(states)) {
      const st = parseSftWalletData(Cell.fromBase64(boc));
      expect(isGenuineSftWallet(Address.parseRaw(addr), st, MINTER, CERT)).toBe(true);
      expect(isGenuineSftWallet(Address.parseRaw(addr), st, MINTER, '00'.repeat(32))).toBe(false);
    }
    const total = Object.values(states).reduce((s, b) => s + (parseSftWalletData(Cell.fromBase64(b)).balances.get(2) ?? 0n), 0n);
    expect(total).toBe(2_000_000_000n); // both golden eggs are somewhere: total supply of kind 2 on-chain
  });
});
