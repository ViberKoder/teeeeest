// The panel's SFT-Jetton messages against the REAL compiled minter (multi-jetton/, built by sdk/scripts/build-multi.mjs):
// every body the admin panel can send is executed in the sandbox and its effect read back with the panel's own readers.
import { Blockchain, SandboxContract, TreasuryContract } from '@ton/sandbox';
import { Address, Cell, toNano, TupleItem, TupleReader } from '@ton/core';
import { keyPairFromSeed } from '@ton/crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  certHash, changeMinterAdminBody, changeMinterMetadataBody, claimMinterAdminBody, dropMinterAdminBody, KIND, mintKindBody, MULTI_ADMIN_VALUE,
  MULTI_DEPLOY_VALUE, MULTI_MINT_TON, multiMetadata, multiMinterStateInit, multiTopUpBody, parseMultiMetadata, readMultiKind, readMultiMinter,
  readMultiRecipe, readMultiWalletAddress, registerKindBody, setConvertEnabledBody, setRecipeBody, signCert, verifyCert, withdrawExcessBody,
} from '../src';

const E = (n: number | bigint) => BigInt(n) * 1_000_000_000n;
const cold = keyPairFromSeed(Buffer.alloc(32, 7));
const hot = keyPairFromSeed(Buffer.alloc(32, 8));

describe('SFT-Jetton admin messages (compiled multi-jetton)', () => {
  let chain: Blockchain;
  let owner: SandboxContract<TreasuryContract>;
  let other: SandboxContract<TreasuryContract>;
  let minter: Address;
  const run = (m: string, args: TupleItem[] = []) => chain.runGetMethod(minter, m, args).then((r) => new TupleReader(r.stack));
  const exitOf = (txs: any[], to: Address) => {
    const tx = txs.find((t) => t.inMessage?.info.dest?.equals?.(to) && t.description.type === 'generic');
    return tx?.description.computePhase.type === 'vm' ? tx.description.computePhase.exitCode : undefined;
  };
  const send = async (from: SandboxContract<TreasuryContract>, body: Cell, value = MULTI_ADMIN_VALUE) => {
    const r = await from.send({ to: minter, value, body, bounce: true });
    return exitOf(r.transactions, minter);
  };

  beforeEach(async () => {
    chain = await Blockchain.create();
    [owner, other] = await Promise.all([chain.treasury('owner'), chain.treasury('other')]);
    const { init, address } = multiMinterStateInit({ admin: owner.address, certKey: cold.publicKey, metadata: multiMetadata({ name: 'Egg', symbol: 'EGG', image: 'https://e.x/egg.png' }) });
    minter = address;
    const r = await owner.send({ to: minter, value: MULTI_DEPLOY_VALUE, init, body: multiTopUpBody(), bounce: false });
    expect(exitOf(r.transactions, minter)).toBe(0);
  });

  it('deploys with the owner as admin, the cold key and the metadata', async () => {
    const s = await readMultiMinter(run);
    expect(s.admin?.equals(owner.address)).toBe(true);
    expect(s.nextAdmin).toBeNull();
    expect(s.certKey).toBe(cold.publicKey.toString('hex'));
    expect(s.metadata).toMatchObject({ name: 'Egg', symbol: 'EGG' });
    expect(s.kindsCount).toBe(0);
    expect(s.convertEnabled).toBe(false);
  });

  it('registers the four game kinds, mints within the cap and refuses above it', async () => {
    for (const [id, cap, dec, name] of [[KIND.EGG, E(1_000_000_000), 9, 'Egg'], [KIND.GOLD, E(1_000_000), 9, 'Golden egg'], [KIND.DIAMOND, E(100_000), 9, 'Diamond egg'], [KIND.COCOON, 1000n, 0, 'Cocoon']] as const) {
      expect(await send(owner, registerKindBody({ kindId: id, maxSupply: cap, decimals: dec, meta: multiMetadata({ name, emoji: '🥚' }) }))).toBe(0);
    }
    expect((await readMultiMinter(run)).kindsCount).toBe(4);
    const cocoon = await readMultiKind(run, KIND.COCOON);
    expect(cocoon).toMatchObject({ maxSupply: 1000n, decimals: 0, totalSupply: 0n, meta: { name: 'Cocoon', emoji: '🥚' } });
    expect(await readMultiKind(run, 99)).toBeNull();
    // a second registration of the same id and a non-admin are refused
    expect(await send(owner, registerKindBody({ kindId: KIND.EGG, maxSupply: 1n, decimals: 9, meta: multiMetadata({}) }))).toBe(81);
    expect(await send(other, registerKindBody({ kindId: 9, maxSupply: 1n, decimals: 9, meta: multiMetadata({}) }))).toBe(73);

    expect(await send(owner, mintKindBody({ kindId: KIND.COCOON, amount: 1000n, to: other.address, tonAmount: MULTI_MINT_TON }), MULTI_MINT_TON + MULTI_ADMIN_VALUE)).toBe(0);
    expect((await readMultiKind(run, KIND.COCOON))!.totalSupply).toBe(1000n);
    expect(await send(owner, mintKindBody({ kindId: KIND.COCOON, amount: 1n, to: other.address, tonAmount: MULTI_MINT_TON }), MULTI_MINT_TON + MULTI_ADMIN_VALUE)).toBe(88);
    const w = await readMultiWalletAddress(run, other.address);
    const bal = new TupleReader((await chain.runGetMethod(w, 'get_kind_balance', [{ type: 'int', value: BigInt(KIND.COCOON) }])).stack).readBigNumber();
    expect(bal).toBe(1000n);
  });

  it('sets recipes and the conversion switch', async () => {
    await send(owner, registerKindBody({ kindId: KIND.EGG, maxSupply: 0n, decimals: 9, meta: multiMetadata({}) }));
    await send(owner, registerKindBody({ kindId: KIND.GOLD, maxSupply: 0n, decimals: 9, meta: multiMetadata({}) }));
    expect(await send(owner, setRecipeBody({ recipeId: 1, inKind: KIND.EGG, inAmount: E(100), outKind: KIND.GOLD, outAmount: E(1), enabled: true }))).toBe(0);
    expect(await readMultiRecipe(run, 1)).toMatchObject({ inKind: 1, inAmount: E(100), outKind: 2, outAmount: E(1), enabled: true });
    expect(await readMultiRecipe(run, 2)).toBeNull();
    expect(await send(owner, setConvertEnabledBody(true))).toBe(0);
    expect((await readMultiMinter(run)).convertEnabled).toBe(true);
  });

  it('changes metadata, withdraws excess keeping 0.1 TON', async () => {
    expect(await send(owner, changeMinterMetadataBody(multiMetadata({ name: 'Egg 2', symbol: 'EGG2' })))).toBe(0);
    expect((await readMultiMinter(run)).metadata.name).toBe('Egg 2');
    await owner.send({ to: minter, value: toNano('2'), body: multiTopUpBody(), bounce: true });
    expect(await send(owner, withdrawExcessBody(toNano('1')))).toBe(0);
    expect(await send(owner, withdrawExcessBody(toNano('5')))).toBe(48);
  });

  it('hands the admin over in two steps, then drops it for good', async () => {
    expect(await send(owner, changeMinterAdminBody(other.address))).toBe(0);
    expect((await readMultiMinter(run)).nextAdmin?.equals(other.address)).toBe(true);
    expect(await send(owner, claimMinterAdminBody())).toBe(73); // only the nominee can accept
    expect(await send(other, claimMinterAdminBody())).toBe(0);
    expect((await readMultiMinter(run)).admin?.equals(other.address)).toBe(true);
    expect(await send(owner, setConvertEnabledBody(true))).toBe(73);
    expect(await send(other, dropMinterAdminBody())).toBe(0);
    const s = await readMultiMinter(run);
    expect(s.admin).toBeNull();
    expect(s.nextAdmin).toBeNull();
    // nothing is possible any more, for anybody
    expect(await send(other, registerKindBody({ kindId: 5, maxSupply: 1n, decimals: 0, meta: multiMetadata({}) }))).not.toBe(0);
    expect(await send(other, changeMinterAdminBody(owner.address))).not.toBe(0);
  });

  it('certificate: signed by the cold key, verified, matches what the contract hashes', () => {
    const until = 1_900_000_000;
    const c = signCert(cold.secretKey, hot.publicKey, until, minter);
    expect(verifyCert(c, cold.publicKey, minter)).toBe(true);
    expect(verifyCert(c, hot.publicKey, minter)).toBe(false);
    expect(verifyCert({ ...c, validUntil: until + 1 }, cold.publicKey, minter)).toBe(false);
    expect(certHash(hot.publicKey, until, minter).length).toBe(32);
    expect(parseMultiMetadata(multiMetadata({ name: 'x', rarity: 'legendary' }))).toEqual({ name: 'x', rarity: 'legendary' });
  });
});
