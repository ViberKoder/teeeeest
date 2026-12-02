// @ts-nocheck
// The SFT claim end to end: the bot (tgcloud/lib/sft.js, plain JS) builds the tree from kind_ledger, signs a voucher with its hot key
// under the cold key's certificate, and hands out a proof; the wallet app's message bodies (@egg/sdk multi) carry it into the REAL
// compiled multi-jetton contracts in the sandbox, where the rare eggs land as on-chain balances and move between players.
import { Blockchain } from '@ton/sandbox';
import { Address, beginCell, Cell, Dictionary, toNano, TupleReader } from '@ton/core';
import { keyPairFromSeed } from '@ton/crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  KIND, multiMetadata, multiMinterStateInit, multiTopUpBody, multiTransferBatchBody, multiTransferBody, multiWalletStateInit, MULTI_CLAIM_TRANSFER_TON,
  MULTI_DEPLOY_VALUE, MULTI_TRANSFER_TON, parseMultiBalances, readMultiWalletAddress, registerKindBody, signCert,
} from '@egg/sdk';
import { resetDb } from 'sdk';
import sftRaw from '../tgcloud/endpoints/sft.js';
import { boundary } from './boundary';
const sftEp = (i: any, c: any) => boundary(sftRaw(i, c));
import { creditKind } from '../tgcloud/lib/ledger.js';
import { setSetting } from '../tgcloud/lib/settings.js';
import { buildSftTree, resetSftCache } from '../tgcloud/lib/sft.js';
import { addressKey, buildDict, uintKey } from '../tgcloud/lib/sftdict.js';
import { publicKeyOf } from '../tgcloud/lib/ed25519.js';
import { Builder } from '../tgcloud/lib/cell.js';

const T0 = 1_800_000_000;
const E = (n: number) => BigInt(n) * 1_000_000_000n;
const cold = keyPairFromSeed(Buffer.alloc(32, 7));
const ctx = (id: number) => ({ initData: { user: { id, first_name: 'u', is_bot: false } } });
const hexOf = (u8: Uint8Array) => Buffer.from(u8).toString('hex');

describe('SFT dictionary (plain JS) matches @ton/core', () => {
  it('has the same root hash as Dictionary for address keys with a nested kinds map', async () => {
    const addrs = Array.from({ length: 37 }, (_, i) => new Address(0, Buffer.alloc(32, i * 7 + 1)));
    const leaves = addrs.map((a, i) => ({ owner: a.toRawString(), amounts: { 2: String(E(i + 1)), ...(i % 3 ? { 4: String(i) } : {}) } }));
    const mine = await buildSftTree(leaves).cell.hash();

    const leafValue = {
      serialize: (v: any, b: any) => {
        const m = Dictionary.empty(Dictionary.Keys.Uint(32), Dictionary.Values.BigVarUint(4));
        for (const [k, a] of Object.entries(v.amounts)) m.set(Number(k), BigInt(a as string));
        b.storeUint(0, 48).storeUint((1n << 48n) - 1n, 48).storeDict(m);
      },
      parse: () => { throw new Error('unused'); },
    };
    const d = Dictionary.empty(Dictionary.Keys.Address(), leafValue);
    for (const l of leaves) d.set(Address.parseRaw(l.owner), l);
    const ref = beginCell().storeDictDirect(d).endCell();
    expect(hexOf(mine)).toBe(ref.hash().toString('hex'));
  });

  it('single-key and uint-key dictionaries match too', async () => {
    const one = buildDict([{ key: uintKey(5, 32), write: (b: any) => b.coins(77n) }], 32);
    const d = Dictionary.empty(Dictionary.Keys.Uint(32), Dictionary.Values.BigVarUint(4));
    d.set(5, 77n);
    expect(hexOf(await one.cell.hash())).toBe(beginCell().storeDictDirect(d).endCell().hash().toString('hex'));
    expect(addressKey('0:' + 'ab'.repeat(32)).length).toBe(267);
    void Builder;
  });
});

describe('SFT claim and on-chain transfers (compiled multi-jetton)', () => {
  let chain: Blockchain;
  let minter: Address;
  let owner: any, alice: any, bob: any;

  const balOf = async (who: Address, kind: number) => {
    const w = multiWalletStateInit(who, minter, cold.publicKey).address;
    const acc = await chain.getContract(w);
    if (acc.accountState?.type !== 'active') return 0n;
    const r = await chain.runGetMethod(w, 'get_kind_balance', [{ type: 'int', value: BigInt(kind) }]);
    return new TupleReader(r.stack).readBigNumber();
  };
  const supplyOf = async (kind: number) => {
    const r = new TupleReader((await chain.runGetMethod(minter, 'get_kind', [{ type: 'int', value: BigInt(kind) }])).stack);
    r.readBigNumber();
    return r.readBigNumber();
  };
  const claimOf = async (tgId: number) => {
    const s = await sftEp({ action: 'state' }, ctx(tgId));
    return s;
  };
  const failures = (txs: any[]) => txs.filter((t) => t.description.type === 'generic' && (t.description.computePhase.type !== 'vm' || t.description.computePhase.exitCode !== 0 || t.description.aborted)).map((t) => t.description.computePhase.exitCode);

  beforeEach(async () => {
    resetDb();
    Date.now = () => T0 * 1000;
    resetSftCache();
    chain = await Blockchain.create();
    chain.now = T0;
    [owner, alice, bob] = await Promise.all(['owner', 'alice', 'bob'].map((n) => chain.treasury(n)));
    const s = multiMinterStateInit({ admin: owner.address, certKey: cold.publicKey, metadata: multiMetadata({ name: 'Egg', symbol: 'EGG' }) });
    minter = s.address;
    await owner.send({ to: minter, value: MULTI_DEPLOY_VALUE, init: s.init, body: multiTopUpBody(), bounce: false });
    for (const [id, cap, dec] of [[KIND.GOLD, E(1_000_000), 9], [KIND.DIAMOND, E(100_000), 9], [KIND.COCOON, 1000n, 0]] as const) {
      await owner.send({ to: minter, value: toNano('0.05'), body: registerKindBody({ kindId: id, maxSupply: cap, decimals: dec, meta: multiMetadata({}) }), bounce: true });
    }
    // the owner panel: the SFT minter and the certificate for the bot's hot key, signed by the cold key
    const hot = Buffer.from(await publicKeyOf(Buffer.from('11'.repeat(32), 'hex')));
    const cert = signCert(cold.secretKey, hot, T0 + 86400 * 365, minter);
    await setSetting('multi_minter', minter.toRawString(), T0);
    await setSetting('multi_cert', JSON.stringify({ ...cert, certKey: cold.publicKey.toString('hex'), at: T0 }), T0);
    // two players whose in-app wallets are linked and verified
    const { db } = await import('sdk');
    const { sql } = await import('sdk/db');
    for (const [id, w] of [[1, alice], [2, bob]] as const) {
      await db.run(sql`INSERT INTO users (tg_id, created_at, address, verified) VALUES (${id}, ${T0}, ${w.address.toRawString()}, 1)`);
    }
  });

  it('derives the wallet address the minter reports', async () => {
    const run = (m: string, a: any[] = []) => chain.runGetMethod(minter, m, a).then((r) => new TupleReader(r.stack));
    for (const who of [alice.address, bob.address]) {
      expect((await readMultiWalletAddress(run, who)).equals(multiWalletStateInit(who, minter, cold.publicKey).address)).toBe(true);
    }
  });

  it('"Get tokens": a transfer of one unit to yourself claims every rare kind; a later transfer to a friend claims only the new part', async () => {
    await creditKind({ tgId: 1, kind: 2, amount: E(3), event: 'inline', ref: 'a1', now: T0, cap: E(1_000_000) });
    await creditKind({ tgId: 1, kind: 4, amount: 2n, event: 'inline', ref: 'a2', now: T0, cap: 1000n });
    const s = await claimOf(1);
    expect(s.ready).toBe(true);
    expect(s.claim.amounts).toEqual({ 2: String(E(3)), 4: '2' });
    const payload = Cell.fromBase64(s.claim.payload);
    const { init, address: wallet } = multiWalletStateInit(alice.address, minter, cold.publicKey);

    const r = await alice.send({
      to: wallet, value: MULTI_CLAIM_TRANSFER_TON, init, bounce: false,
      body: multiTransferBody({ kindId: 2, amount: 1n, to: alice.address, excessesTo: alice.address, customPayload: payload }),
    });
    expect(failures(r.transactions)).toEqual([]);
    expect(await balOf(alice.address, 2)).toBe(E(3));
    expect(await balOf(alice.address, 4)).toBe(2n);
    expect(await supplyOf(2)).toBe(E(3));
    if (process.env.SFT_COST) {
      const fees = r.transactions.reduce((a: bigint, t: any) => a + t.totalFees.coins, 0n);
      const fwd = r.transactions.reduce((a: bigint, t: any) => a + t.outMessages.values().reduce((x: bigint, m: any) => x + (m.info.fwdFee ?? 0n), 0n), 0n);
      const w = await chain.getContract(wallet);
      console.log('claim+transfer fees', fees, 'fwd', fwd, 'wallet balance', w.balance);
    }

    // more golden eggs hatched: a new epoch; sending to Bob claims the extra 2 inside the same transfer
    await creditKind({ tgId: 1, kind: 2, amount: E(2), event: 'inline', ref: 'a3', now: T0, cap: E(1_000_000) });
    Date.now = () => (T0 + 60) * 1000;
    const s2 = await claimOf(1);
    expect(s2.claim.epoch).toBe(s.claim.epoch + 1);
    const r2 = await alice.send({
      to: wallet, value: MULTI_CLAIM_TRANSFER_TON, bounce: true,
      body: multiTransferBody({ kindId: 2, amount: E(4), to: bob.address, excessesTo: alice.address, customPayload: Cell.fromBase64(s2.claim.payload) }),
    });
    expect(failures(r2.transactions)).toEqual([]);
    expect(await balOf(alice.address, 2)).toBe(E(1));
    expect(await balOf(bob.address, 2)).toBe(E(4));
    expect(await supplyOf(2)).toBe(E(5));

    // replaying the same proof claims nothing more; a plain transfer needs no payload at all
    const r3 = await alice.send({ to: wallet, value: MULTI_TRANSFER_TON, bounce: true, body: multiTransferBody({ kindId: 4, amount: 1n, to: bob.address, excessesTo: alice.address, customPayload: Cell.fromBase64(s2.claim.payload) }) });
    expect(failures(r3.transactions)).toEqual([]);
    expect(await balOf(alice.address, 4)).toBe(1n);
    expect(await balOf(bob.address, 4)).toBe(1n);
    expect(await supplyOf(2)).toBe(E(5));
  });

  it('a batch moves several kinds at once, and the wallet is locked to the account once a proof was handed out', async () => {
    await creditKind({ tgId: 2, kind: 3, amount: E(1), event: 'inline', ref: 'b1', now: T0, cap: E(100_000) });
    await creditKind({ tgId: 2, kind: 4, amount: 5n, event: 'inline', ref: 'b2', now: T0, cap: 1000n });
    const s = await claimOf(2);
    const { db } = await import('sdk');
    const { sql } = await import('sdk/db');
    expect((await db.get(sql`SELECT locked AS l FROM users WHERE tg_id = 2`)).l).toBe(1);
    const { init, address } = multiWalletStateInit(bob.address, minter, cold.publicKey);
    const r = await bob.send({
      to: address, value: MULTI_CLAIM_TRANSFER_TON + MULTI_TRANSFER_TON, init, bounce: false,
      body: multiTransferBatchBody({ items: [{ kindId: 3, amount: E(1) / 2n }, { kindId: 4, amount: 3n }], to: alice.address, excessesTo: bob.address, customPayload: Cell.fromBase64(s.claim.payload) }),
    });
    expect(failures(r.transactions)).toEqual([]);
    expect(await balOf(alice.address, 3)).toBe(E(1) / 2n);
    expect(await balOf(alice.address, 4)).toBe(3n);
    expect(await balOf(bob.address, 4)).toBe(2n);
  });

  it('serves nothing until the owner set the minter and a certificate for the bot key', async () => {
    await setSetting('multi_cert', '', T0);
    await creditKind({ tgId: 1, kind: 2, amount: E(1), event: 'inline', ref: 'c1', now: T0, cap: E(1_000_000) });
    const s = await claimOf(1);
    expect(s.ready).toBe(false);
    expect(s.reason).toBe('no-cert');
    expect(s.claim).toBeNull();
    expect(s.kinds.find((k: any) => k.id === 2).earned).toBe(String(E(1)));
  });
});
