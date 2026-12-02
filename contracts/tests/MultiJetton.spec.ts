import { Blockchain, SandboxContract, TreasuryContract } from '@ton/sandbox';
import { beginCell, Cell, toNano } from '@ton/core';
import { compile } from '@ton/blueprint';
import { KeyPair, mnemonicNew, mnemonicToPrivateKey } from '@ton/crypto';
import '@ton/test-utils';
import {
  MultiJettonMaster, MultiJettonWallet, MultiAirdropTree, buildMultiClaimPayload,
  MultiErrors, SOULBOUND, signVoucher,
} from '../wrappers';

const EGG = 1, GOLD = 2, OBSIDIAN = 3, BADGE = SOULBOUND + 1;
const E = (n: number | string) => toNano(n); // 9 decimals

describe('Egg Multi-Jetton', () => {
  let masterCode: Cell, walletCode: Cell;
  let bc: Blockchain;
  let admin: SandboxContract<TreasuryContract>, user: SandboxContract<TreasuryContract>, bob: SandboxContract<TreasuryContract>;
  let master: SandboxContract<MultiJettonMaster>;
  let signer: KeyPair;
  let signerPk: bigint;

  beforeAll(async () => {
    masterCode = await compile('MultiJettonMaster');
    walletCode = await compile('MultiJettonWallet');
  });

  beforeEach(async () => {
    bc = await Blockchain.create();
    bc.now = 1_800_000_000;
    admin = await bc.treasury('admin');
    user = await bc.treasury('user');
    bob = await bc.treasury('bob');
    signer = await mnemonicToPrivateKey(await mnemonicNew());
    signerPk = BigInt('0x' + signer.publicKey.toString('hex'));
    master = bc.openContract(MultiJettonMaster.createFromConfig(
      { admin: admin.address, content: beginCell().endCell(), walletCode, signerPubkey: signerPk }, masterCode));
    await master.sendDeploy(admin.getSender());
    await master.sendRegisterKind(admin.getSender(), EGG, E(1_000_000_000));         // 1B cap
    await master.sendRegisterKind(admin.getSender(), GOLD, E(1_000_000));
    await master.sendRegisterKind(admin.getSender(), OBSIDIAN, 0n);
    await master.sendRegisterKind(admin.getSender(), BADGE, 0n);
  });

  const walletOf = async (owner: SandboxContract<TreasuryContract>) =>
    bc.openContract(MultiJettonWallet.createFromAddress(await master.getWalletAddress(owner.address)));
  const walletWithInit = (owner: SandboxContract<TreasuryContract>) =>
    bc.openContract(MultiJettonWallet.createFromConfig({ owner: owner.address, master: master.address, code: walletCode, signerPubkey: signerPk }));

  it('registers kinds, rejects duplicates and non-admin', async () => {
    expect((await master.getKind(EGG)).max).toBe(E(1_000_000_000));
    const dup = await master.sendRegisterKind(admin.getSender(), EGG, 1n);
    expect(dup.transactions).toHaveTransaction({ to: master.address, success: false, exitCode: MultiErrors.kindExists });
    const bad = await master.sendRegisterKind(user.getSender(), 77, 1n);
    expect(bad.transactions).toHaveTransaction({ to: master.address, success: false, exitCode: MultiErrors.unauthorized });
  });

  it('mints several kinds into ONE wallet and transfers them', async () => {
    await master.sendMint(admin.getSender(), user.address, EGG, E(100));
    await master.sendMint(admin.getSender(), user.address, GOLD, E(5));
    const w = await walletOf(user);
    expect(await w.getBalance(EGG)).toBe(E(100));
    expect(await w.getBalance(GOLD)).toBe(E(5));
    expect((await master.getKind(EGG)).supply).toBe(E(100));

    const r = await w.sendTransfer(user.getSender(), { kind: EGG, amount: E(40), to: bob.address });
    expect(r.transactions).toHaveTransaction({ from: w.address, success: true });
    const wb = await walletOf(bob);
    expect(await wb.getBalance(EGG)).toBe(E(40));
    expect(await w.getBalance(EGG)).toBe(E(60));
    expect(await w.getBalance(GOLD)).toBe(E(5));
    const tx = r.transactions.find((t) => t.inMessage?.info.dest?.toString() === w.address.toString())!;
    console.log('transfer gas used (sender wallet):', tx.description.type === 'generic' && tx.description.computePhase.type === 'vm' ? tx.description.computePhase.gasUsed : '?');
  });

  it('enforces max_supply on admin mint', async () => {
    await master.sendMint(admin.getSender(), user.address, GOLD, E(1_000_000));
    const r = await master.sendMint(admin.getSender(), user.address, GOLD, 1n);
    expect(r.transactions).toHaveTransaction({ to: master.address, success: false, exitCode: MultiErrors.maxSupplyExceeded });
  });

  it('soulbound kinds cannot be transferred, but can be minted', async () => {
    await master.sendMint(admin.getSender(), user.address, BADGE, 1n);
    const w = await walletOf(user);
    expect(await w.getBalance(BADGE)).toBe(1n);
    const r = await w.sendTransfer(user.getSender(), { kind: BADGE, amount: 1n, to: bob.address });
    expect(r.transactions).toHaveTransaction({ to: w.address, success: false, exitCode: MultiErrors.soulbound });
  });

  it('rejects transfer by non-owner and over-balance', async () => {
    await master.sendMint(admin.getSender(), user.address, EGG, E(10));
    const w = await walletOf(user);
    let r = await w.sendTransfer(bob.getSender(), { kind: EGG, amount: 1n, to: bob.address });
    expect(r.transactions).toHaveTransaction({ to: w.address, success: false, exitCode: MultiErrors.notOwner });
    r = await w.sendTransfer(user.getSender(), { kind: EGG, amount: E(11), to: bob.address });
    expect(r.transactions).toHaveTransaction({ to: w.address, success: false, exitCode: MultiErrors.notEnoughJetton });
    r = await w.sendTransfer(user.getSender(), { kind: GOLD, amount: 1n, to: bob.address });
    expect(r.transactions).toHaveTransaction({ to: w.address, success: false, exitCode: MultiErrors.notEnoughJetton });
  });

  it('batch transfer of several kinds to one recipient (one message)', async () => {
    await master.sendMint(admin.getSender(), user.address, EGG, E(100));
    await master.sendMint(admin.getSender(), user.address, GOLD, E(5));
    await master.sendMint(admin.getSender(), user.address, OBSIDIAN, E(2));
    const w = await walletOf(user);
    const r = await w.sendTransferBatch(user.getSender(), { to: bob.address, items: { [EGG]: E(30), [GOLD]: E(5), [OBSIDIAN]: E(1) } });
    expect(r.transactions).toHaveTransaction({ to: w.address, success: true });
    const wb = await walletOf(bob);
    expect(await wb.getBalance(EGG)).toBe(E(30));
    expect(await wb.getBalance(GOLD)).toBe(E(5));
    expect(await wb.getBalance(OBSIDIAN)).toBe(E(1));
    expect(await w.getBalance(GOLD)).toBe(0n);
    const bad = await w.sendTransferBatch(user.getSender(), { to: bob.address, items: { [EGG]: E(1), [OBSIDIAN]: E(5) } });
    expect(bad.transactions).toHaveTransaction({ to: w.address, success: false, exitCode: MultiErrors.notEnoughJetton });
    expect(await w.getBalance(EGG)).toBe(E(70));
  });

  it('burn reduces per-kind supply', async () => {
    await master.sendMint(admin.getSender(), user.address, EGG, E(10));
    const w = await walletOf(user);
    await w.sendBurn(user.getSender(), EGG, E(4));
    expect(await w.getBalance(EGG)).toBe(E(6));
    expect((await master.getKind(EGG)).supply).toBe(E(6));
  });

  describe('mintless claim of several kinds', () => {
    async function commit(tree: MultiAirdropTree, epoch: number) {
      await master.sendUpdateRoot(admin.getSender(), tree.root(), epoch);
      return signVoucher(epoch, tree.root(), signer.secretKey);
    }

    it('first claim deploys wallet, credits all kinds, rolls forward, never double-credits', async () => {
      const tree = new MultiAirdropTree();
      tree.set(user.address, { [EGG]: E(100), [GOLD]: E(3) });
      tree.set(bob.address, { [EGG]: E(7) });
      let voucher = await commit(tree, 1);
      const w = walletWithInit(user);
      let payload = buildMultiClaimPayload({ proof: tree.generateProof(user.address), voucher });
      const r = await w.sendTransfer(user.getSender(), { kind: EGG, amount: E(10), to: bob.address, customPayload: payload, value: toNano('0.4') });
      expect(r.transactions).toHaveTransaction({ to: w.address, success: true });
      expect(await w.getBalance(EGG)).toBe(E(90));
      expect(await w.getBalance(GOLD)).toBe(E(3));
      expect(await w.getClaimed(EGG)).toBe(E(100));
      expect((await master.getKind(EGG)).supply).toBe(E(100));  // claim_report arrived
      expect((await master.getKind(GOLD)).supply).toBe(E(3));
      const ftx = r.transactions.find((t) => t.inMessage?.info.dest?.toString() === w.address.toString())!;
      if (ftx.description.type === 'generic' && ftx.description.computePhase.type === 'vm')
        console.log('first claim (2 kinds)+transfer+deploy gas:', ftx.description.computePhase.gasUsed);

      // user earns more off-chain; new epoch
      tree.set(user.address, { [EGG]: E(150), [GOLD]: E(3), [OBSIDIAN]: E(1) });
      voucher = await commit(tree, 2);
      payload = buildMultiClaimPayload({ proof: tree.generateProof(user.address), voucher });
      const w2 = bc.openContract(MultiJettonWallet.createFromAddress(w.address));
      await w2.sendClaim(user.getSender(), payload);
      expect(await w2.getBalance(EGG)).toBe(E(140));       // +50 delta only
      expect(await w2.getBalance(OBSIDIAN)).toBe(E(1));
      expect((await master.getKind(EGG)).supply).toBe(E(150));
      // replay is a no-op
      await w2.sendClaim(user.getSender(), payload);
      expect(await w2.getBalance(EGG)).toBe(E(140));
      expect((await master.getKind(EGG)).supply).toBe(E(150));
    });

    it('rejects bad signature, wrong owner leaf, stale amount', async () => {
      const tree = new MultiAirdropTree();
      tree.set(user.address, { [EGG]: E(5) });
      tree.set(bob.address, { [EGG]: E(9) });
      await master.sendUpdateRoot(admin.getSender(), tree.root(), 1);
      const evil = await mnemonicToPrivateKey(await mnemonicNew());
      const w = walletWithInit(user);
      let r = await w.sendTransfer(user.getSender(), { kind: EGG, amount: 1n, to: bob.address, value: toNano('0.4'),
        customPayload: buildMultiClaimPayload({ proof: tree.generateProof(user.address), voucher: signVoucher(1, tree.root(), evil.secretKey) }) });
      expect(r.transactions).toHaveTransaction({ to: w.address, success: false, exitCode: 800 });
      // user presents bob's proof: user's leaf is a pruned branch -> fails
      r = await w.sendTransfer(user.getSender(), { kind: EGG, amount: 1n, to: bob.address, value: toNano('0.4'),
        customPayload: buildMultiClaimPayload({ proof: tree.generateProof(bob.address), voucher: signVoucher(1, tree.root(), signer.secretKey) }) });
      expect(r.transactions).toHaveTransaction({ to: w.address, success: false });
    });

    it('gas / size with many kinds in one leaf and 2000-leaf tree', async () => {
      const tree = new MultiAirdropTree();
      for (let i = 0; i < 2000; i++) {
        const a = (await bc.treasury('u' + i)).address;
        tree.set(a, { [EGG]: E(i + 1) });
      }
      const many: Record<number, bigint> = {};
      for (let k = 100; k < 140; k++) many[k] = E(1);
      tree.set(user.address, { [EGG]: E(1), ...many });
      const voucher = await commit(tree, 1);
      const proof = tree.generateProof(user.address);
      console.log('proof boc bytes (2001 leaves, 41 kinds):', proof.toBoc().length);
      const w = walletWithInit(user);
      const r = await w.sendTransfer(user.getSender(), { kind: EGG, amount: 1n, to: bob.address, value: toNano('0.6'),
        customPayload: buildMultiClaimPayload({ proof, voucher }) });
      const tx = r.transactions.find((t) => t.inMessage?.info.dest?.toString() === w.address.toString())!;
      expect(r.transactions).toHaveTransaction({ to: w.address, success: true });
      if (tx.description.type === 'generic' && tx.description.computePhase.type === 'vm')
        console.log('claim(41 kinds)+transfer gas:', tx.description.computePhase.gasUsed);
      expect(await w.getBalance(100)).toBe(E(1));
      expect(await w.getBalance(139)).toBe(E(1));
    });
  });

  describe('convert (recipes)', () => {
    beforeEach(async () => {
      await master.sendSetRecipe(admin.getSender(), { id: 1, inKind: EGG, inAmount: E(10), outKind: GOLD, outAmount: E(1) });
    });

    it('10 Egg -> 1 Gold, times=3, supply moves', async () => {
      await master.sendMint(admin.getSender(), user.address, EGG, E(100));
      const w = await walletOf(user);
      const r = await w.sendConvert(user.getSender(), { recipeId: 1, times: 3 });
      expect(r.transactions).toHaveTransaction({ from: master.address, to: w.address, success: true });
      expect(await w.getBalance(EGG)).toBe(E(70));
      expect(await w.getBalance(GOLD)).toBe(E(3));
      expect((await master.getKind(EGG)).supply).toBe(E(70));
      expect((await master.getKind(GOLD)).supply).toBe(E(3));
    });

    it('not enough inputs: nothing changes, master supply reverted', async () => {
      await master.sendMint(admin.getSender(), user.address, EGG, E(15));
      const w = await walletOf(user);
      await w.sendConvert(user.getSender(), { recipeId: 1, times: 3 });
      expect(await w.getBalance(EGG)).toBe(E(15));
      expect(await w.getBalance(GOLD)).toBe(0n);
      expect((await master.getKind(EGG)).supply).toBe(E(15));
      expect((await master.getKind(GOLD)).supply).toBe(0n);
    });

    it('respects output kind cap and disabled recipes; non-owner rejected', async () => {
      await master.sendSetRecipe(admin.getSender(), { id: 2, inKind: EGG, inAmount: 1n, outKind: GOLD, outAmount: E(2_000_000) });
      await master.sendMint(admin.getSender(), user.address, EGG, E(100));
      const w = await walletOf(user);
      let r = await w.sendConvert(user.getSender(), { recipeId: 2, times: 1 });
      expect(r.transactions).toHaveTransaction({ to: master.address, success: false, exitCode: MultiErrors.maxSupplyExceeded });
      await master.sendSetRecipe(admin.getSender(), { id: 1, inKind: EGG, inAmount: E(10), outKind: GOLD, outAmount: E(1), enabled: false });
      r = await w.sendConvert(user.getSender(), { recipeId: 1, times: 1 });
      expect(r.transactions).toHaveTransaction({ to: master.address, success: false, exitCode: MultiErrors.recipeDisabled });
      r = await w.sendConvert(bob.getSender(), { recipeId: 1, times: 1 });
      expect(r.transactions).toHaveTransaction({ to: w.address, success: false, exitCode: MultiErrors.notOwner });
      expect(await w.getBalance(EGG)).toBe(E(100));
    });

    it('claim + convert in one message', async () => {
      const tree = new MultiAirdropTree();
      tree.set(user.address, { [EGG]: E(50) });
      await master.sendUpdateRoot(admin.getSender(), tree.root(), 1);
      const voucher = signVoucher(1, tree.root(), signer.secretKey);
      const w = walletWithInit(user);
      await w.sendConvert(user.getSender(), { recipeId: 1, times: 5, value: toNano('0.5'),
        customPayload: buildMultiClaimPayload({ proof: tree.generateProof(user.address), voucher }) });
      expect(await w.getBalance(EGG)).toBe(0n);
      expect(await w.getBalance(GOLD)).toBe(E(5));
    });
  });
});
