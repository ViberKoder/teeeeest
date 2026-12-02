// The launch profile of the 1-billion game, deployed exactly as the owner will deploy it (from the plan's own StateInit and body),
// then checked against what the contract really enforces.
import { Blockchain, SandboxContract, TreasuryContract } from '@ton/sandbox';
import { Address, contractAddress, loadStateInit, toNano, TupleReader } from '@ton/core';
import { keyPairFromSeed } from '@ton/crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { askToClaimBody, Attach, EggTree, eggWalletCode, Err, LAUNCH, launchPlan, signRoot, signedRootCell, walletStateInit } from '../src';

const E = (n: number | bigint) => BigInt(n) * 1_000_000_000n;
const T0 = 1_800_000_000;
const pub = keyPairFromSeed(Buffer.alloc(32, 9));

describe('launch plan', () => {
  let chain: Blockchain;
  let owner: SandboxContract<TreasuryContract>; // the person's own wallet: it deploys and is the admin
  let alice: SandboxContract<TreasuryContract>;
  let minter: Address;

  const plan = (extra = {}) => launchPlan({ network: 'mainnet', admin: owner.address, publisherKey: pub.publicKey, launchAt: T0, image: 'https://example.org/egg.png', ...extra });
  const get = async (a: Address, m: string) => new TupleReader((await chain.runGetMethod(a, m)).stack);
  const exitOf = (txs: any[], to: Address) => {
    const tx = txs.find((t) => t.inMessage?.info.dest?.toString() === to.toString() && t.description.type === 'generic');
    return tx?.description.computePhase.type === 'vm' ? tx.description.computePhase.exitCode : undefined;
  };

  beforeEach(async () => {
    chain = await Blockchain.create();
    chain.now = T0;
    [owner, alice] = await Promise.all(['owner', 'alice'].map((n) => chain.treasury(n)));
  });

  it('the deeplink payload (init + body) deploys the very address the plan announced, with the planned limits', async () => {
    const p = plan();
    expect(p.warnings).toEqual([]);
    const init = loadStateInit(p.init.beginParse());
    expect(contractAddress(0, init).equals(p.address)).toBe(true);
    expect(p.deeplink).toContain(p.addressText);
    expect(p.deeplink).toContain(`amount=${LAUNCH.deployValue}`);
    minter = p.address;
    await owner.send({ to: p.address, value: p.deployValue, init, bounce: false, body: p.body });

    const lim = await get(minter, 'get_limits');
    const [maxGrowth, period, , , maxTotal, walletDaily, walletBurst, launchAt, frozen] = [lim.readBigNumber(), lim.readBigNumber(), lim.readBigNumber(), lim.readBigNumber(), lim.readBigNumber(), lim.readBigNumber(), lim.readBigNumber(), lim.readBigNumber(), lim.readBigNumber()];
    expect(maxGrowth).toBe(E(2_000_000));
    expect(period).toBe(3600n);
    expect(maxTotal).toBe(0n);
    expect(walletDaily).toBe(E(100_000));
    expect(walletBurst).toBe(E(1_000_000));
    expect(launchAt).toBe(BigInt(T0));
    expect(frozen).toBe(0n);
    expect((await get(minter, 'get_max_supply')).readBigNumber()).toBe(E(1_000_000_000));
    expect((await get(minter, 'get_publisher_key')).readBigNumber()).toBe(BigInt('0x' + pub.publicKey.toString('hex')));
    const data = await get(minter, 'get_jetton_data');
    expect(data.readBigNumber()).toBe(0n); // total supply: nothing exists until a claim
  });

  it('works end to end under the profile: a normal claim lands, one wallet can not be owed more than its burst, a root can not outgrow the hour', async () => {
    const p = plan();
    minter = p.address;
    await owner.send({ to: p.address, value: p.deployValue, init: loadStateInit(p.init.beginParse()), bounce: false, body: p.body });
    const root = (tree: EggTree, seq: bigint) => signedRootCell(signRoot(minter, tree.treeRoot, tree.total, seq, pub.secretKey));
    const { init, address: wallet } = walletStateInit(alice.address, minter, eggWalletCode);

    // a normal player: 1 234 EGG
    const small = new EggTree([{ owner: alice.address, cumulative: E(1_234) }, { owner: owner.address, cumulative: E(5) }]);
    await alice.send({ to: wallet, value: Attach.claim, init, body: askToClaimBody({ cumulative: E(1_234), proof: small.proof(alice.address)!, root: root(small, 1n) }) });
    expect((await get(wallet, 'get_wallet_data')).readBigNumber()).toBe(E(1_234));

    // a leaf above the per-wallet ceiling (burst 1 000 000 EGG + a day's 100 000) is refused, even though the root is signed and under the hour's growth
    const whale = new EggTree([{ owner: alice.address, cumulative: E(1_300_000) }, { owner: owner.address, cumulative: E(5) }]);
    chain.now = T0 + 3700; // a new growth window, so only the wallet ceiling can stop it
    const res = await alice.send({ to: wallet, value: Attach.claim, body: askToClaimBody({ cumulative: E(1_300_000), proof: whale.proof(alice.address)!, root: root(whale, 2n) }) });
    expect(exitOf(res.transactions, minter)).toBe(Err.walletRate);
    expect((await get(wallet, 'get_wallet_data')).readBigNumber()).toBe(E(1_234));

    // many wallets together: a root promising more than 2 M EGG in one hour is refused
    const crowd = new EggTree(Array.from({ length: 5 }, (_, i) => ({ owner: new Address(0, Buffer.alloc(32, i + 1)), cumulative: E(900_000) })).concat([{ owner: alice.address, cumulative: E(1_300) }]));
    chain.now = T0 + 7400;
    const res2 = await alice.send({ to: wallet, value: Attach.claim, body: askToClaimBody({ cumulative: E(1_300), proof: crowd.proof(alice.address)!, root: root(crowd, 3n) }) });
    expect(exitOf(res2.transactions, minter)).toBe(Err.growthLimit);
  });

  it('refuses unsafe numbers and warns about borderline ones', () => {
    const base = { network: 'mainnet' as const, admin: owner.address, publisherKey: pub.publicKey, image: 'https://example.org/e.png' };
    expect(() => launchPlan({ ...base, publisherKey: Buffer.alloc(32) })).toThrow(/zeros/);
    expect(() => launchPlan({ ...base, publisherKey: Buffer.alloc(31, 1) })).toThrow(/32 bytes/);
    expect(() => launchPlan({ ...base, overrides: { maxGrowth: 0n } })).toThrow(/maxGrowth/);
    expect(() => launchPlan({ ...base, overrides: { periodSeconds: 5 } })).toThrow(/periodSeconds/);
    expect(launchPlan({ ...base, overrides: { maxGrowth: E(5_000_000) } }).warnings.join()).toMatch(/5 %/);
    expect(launchPlan({ ...base, image: undefined }).warnings.join()).toMatch(/IMAGE/);
    expect(launchPlan({ ...base }).addressText.startsWith('UQ')).toBe(true);
    expect(launchPlan({ ...base, network: 'testnet' }).addressText.startsWith('0Q')).toBe(true);
  });

  it('is deterministic: the same inputs give the same address (so the owner can re-check the plan)', () => {
    expect(plan().addressText).toBe(plan().addressText);
    expect(plan({ launchAt: T0 + 1 }).addressText).not.toBe(plan().addressText);
  });
});
void toNano;
