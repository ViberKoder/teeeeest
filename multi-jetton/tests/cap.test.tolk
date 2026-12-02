import "@acton/emulation/network"
import "@acton/emulation/testing"
import "@acton/testing/expect"
import "@contracts/errors"
import "@contracts/messages"
import "@contracts/storage"
import "@wrappers/MultiMinter.gen"
import "@wrappers/MultiWallet.gen"
import "test-utils"

// The cap (maxSupply) must hold for EVERYTHING that exists: mint + claim + convert - burn.

fun twoUserTree(env: Env, kindId: uint32, aliceAmount: int, bobAmount: int): map<
    address,
    AirdropLeaf,
> {
    var tree: map<address, AirdropLeaf> = [];
    tree.set(env.alice.address, leafOf(amounts1(kindId, aliceAmount)));
    tree.set(env.bob.address, leafOf(amounts1(kindId, bobAmount)));
    return tree;
}

get fun `test cap: claims count in supply and can never push a kind above maxSupply`() {
    val env = setupEnv();                       // COCOON: maxSupply 1000, 0 decimals
    val tree = twoUserTree(env, COCOON, 800, 800);
    val payload = payloadFor(env, tree, 1);
    // alice claims 800 -> fits
    expect(
        claimTransfer(
            env,
            env.alice.address,
            COCOON,
            1,
            env.carol.address,
            payload,
        ),
    ).toHaveAllSuccessfulTxs();
    expect(supplyOf(env, COCOON)).toEqual(800);
    // bob wants 800 more -> 1600 > 1000: denied (nothing credited), but his transfer of another kind is not blocked
    mintOk(env, EGG, 5 * ONE, env.bob.address);
    val res = claimTransfer(
        env,
        env.bob.address,
        EGG,
        ONE,
        env.carol.address,
        payload,
    );
    expect(res).toHaveAllSuccessfulTxs();
    val b = walletOf(env, env.bob.address);
    expect(kindBalance(b, COCOON)).toEqual(0);
    expect(b.getClaimed(COCOON)).toEqual(0);
    expect(supplyOf(env, COCOON)).toEqual(800);
    expect(b.getClaimState().pendingId).toEqual(0);
    expect(kindBalance(walletOf(env, env.carol.address), EGG)).toEqual(ONE);
    // mint is limited the same way: 800 + 201 > 1000
    expect(mintKind(env, COCOON, 201, env.carol.address)).toHaveFailedTx<MintKind>({
        to: env.minter.address,
        exitCode: Errors.MaxSupplyExceeded,
    });
    // alice burns 700 -> room for bob (supply 100 + 800 = 900)
    expect(
        walletOf(env, env.alice.address).sendAskToBurn(
            env.alice.address,
            0,
            COCOON,
            700,
            env.alice.address,
            null,
            { value: TRANSFER_VALUE },
        ),
    ).toHaveAllSuccessfulTxs();
    expect(supplyOf(env, COCOON)).toEqual(100); // 800 claimed - 700 burned
    expect(
        claimTransfer(
            env,
            env.bob.address,
            EGG,
            ONE,
            env.carol.address,
            payload,
        ),
    ).toHaveAllSuccessfulTxs();
    expect(kindBalance(b, COCOON)).toEqual(800);
    expect(supplyOf(env, COCOON)).toEqual(900);
}

get fun `test cap: mint plus claim of the 1 billion Egg are counted together, exact boundary`() {
    val env = setupEnv();
    val limit = 1000000000 * ONE;
    mintOk(env, EGG, limit - 5 * ONE, env.carol.address);
    var tree: map<address, AirdropLeaf> = [];
    tree.set(env.alice.address, leafOf(amounts1(EGG, 6 * ONE)));
    tree.set(env.bob.address, leafOf(amounts1(EGG, 5 * ONE)));
    val payload = payloadFor(env, tree, 1);
    // alice wants 6 but only 5 are left -> denied
    expect(
        claimTransfer(
            env,
            env.alice.address,
            GOLD,
            1,
            env.carol.address,
            payload,
        ),
    ).toHaveFailedTx<AskToTransfer>({ exitCode: Errors.BalanceError });
    expect(supplyOf(env, EGG)).toEqual(limit - 5 * ONE);
    // bob wants exactly 5 -> granted, supply == limit
    mintOk(env, GOLD, ONE, env.bob.address);
    expect(
        claimTransfer(
            env,
            env.bob.address,
            GOLD,
            1,
            env.carol.address,
            payload,
        ),
    ).toHaveAllSuccessfulTxs();
    expect(supplyOf(env, EGG)).toEqual(limit);
    expect(kindBalance(walletOf(env, env.bob.address), EGG)).toEqual(5 * ONE);
    expect(mintKind(env, EGG, 1, env.carol.address)).toHaveFailedTx<MintKind>({ to: env
            .minter
            .address, exitCode: Errors.MaxSupplyExceeded });
}

get fun `test cap: unregistered kind in a leaf is never granted and never counted`() {
    val env = setupEnv();
    val tree = twoUserTree(env, 999, 50, 1);
    mintOk(env, EGG, ONE, env.alice.address);
    expect(
        claimTransfer(
            env,
            env.alice.address,
            EGG,
            1,
            env.bob.address,
            payloadFor(env, tree, 1),
        ),
    ).toHaveAllSuccessfulTxs();
    expect(kindBalance(walletOf(env, env.alice.address), 999)).toEqual(0);
    expect(walletOf(env, env.alice.address).getClaimed(999)).toEqual(0);
}

get fun `test cap: claim repeated while nothing new - no second trip to the minter`() {
    val env = setupEnv();
    val tree = twoUserTree(env, EGG, 100 * ONE, ONE);
    val payload = payloadFor(env, tree, 1);
    expect(
        claimTransfer(
            env,
            env.alice.address,
            EGG,
            ONE,
            env.bob.address,
            payload,
        ),
    ).toHaveAllSuccessfulTxs();
    val again = claimTransfer(
        env,
        env.alice.address,
        EGG,
        ONE,
        env.bob.address,
        payload,
    );
    expect(again).toHaveAllSuccessfulTxs();
    expect(again).toNotHaveTx({ to: env.minter.address });
    expect(supplyOf(env, EGG)).toEqual(100 * ONE);
    expect(kindBalance(walletOf(env, env.alice.address), EGG)).toEqual(98 * ONE);
}

// ---------------------------------------------------------------- forged messages of the new protocol

get fun `test cap forged: ClaimReserve from a stranger or with a lied owner is rejected, supply untouched`() {
    val env = setupEnv();
    var deltas: map<uint32, coins> = [];
    deltas.set(EGG, 500 * ONE);
    val res = env
        .minter
        .sendClaimReserve(
            env.bob.address,
            1,
            env.alice.address,
            deltas,
            beginCell().endCell(),
            { value: grams("0.3") },
        );
    expect(res).toHaveFailedTx<ClaimReserve>({ to: env
            .minter
            .address, exitCode: Errors.NotValidWallet });
    // bob's real wallet cannot reserve in the name of alice
    mintOk(env, EGG, ONE, env.bob.address);
    val bw = walletOf(env, env.bob.address);
    val res2 = env
        .minter
        .sendClaimReserve(
            bw.address,
            1,
            env.alice.address,
            deltas,
            beginCell().endCell(),
            { value: grams("0.3") },
        );
    expect(res2).toHaveFailedTx<ClaimReserve>({ to: env
            .minter
            .address, exitCode: Errors.NotValidWallet });
    expect(supplyOf(env, EGG)).toEqual(ONE);
}

get fun `test cap forged: ClaimGrant from a stranger, or without a pending request, credits nothing`() {
    val env = setupEnv();
    val a = mintOk(env, EGG, ONE, env.alice.address);
    var granted: map<uint32, coins> = [];
    granted.set(EGG, 1000 * ONE);
    val r1 = a.sendClaimGrant(
        env.bob.address,
        1,
        granted,
        beginCell().endCell(),
        { value: grams("0.3") },
    );
    expect(r1).toHaveFailedTx<ClaimGrant>({ to: a.address, exitCode: Errors.NotValidWallet });
    // even the real minter cannot credit without a request from the wallet (play the minter: not possible here,
    // so check through the wallet's own rule: pendingId == 0 -> ignored). The wallet of a fake-minter setup:
    val fakeMinter = testing.treasury("fake-minter");
    val balances: map<uint32, coins> = [];
    val w = MultiWallet.fromStorage({
        ownerAddress: env.alice.address,
        minterAddress: fakeMinter.address,
        certKey: env.cold.publicKey,
        balances,
        claim: emptyClaimState().toCell(),
    });
    val deployMsg = createMessage({
        bounce: false,
        value: grams("1"),
        dest: {
            workchain: BASECHAIN,
            stateInit: w.stateInit!,
            toShard: w.toShard,
        },
        body: TopUpGrams {},
    });
    expect(net.send(env.alice.address, deployMsg)).toHaveAllSuccessfulTxs();
    expect(
        w.sendClaimGrant(
            fakeMinter.address,
            1,
            granted,
            beginCell().endCell(),
            { value: grams("0.3") },
        ),
    ).toHaveAllSuccessfulTxs();
    expect(kindBalance(w, EGG)).toEqual(0);
}

get fun `test cap: if the minter bounces the reservation, the wallet unlocks and the claim can be retried`() {
    val env = setupEnv();
    // wallet whose minter address has no contract at all: the ClaimReserve bounces
    val ghost = MultiMinter
        .fromStorage({
            adminAddress: env.admin.address,
            nextAdminAddress: null,
            certKey: env.cold.publicKey,
            metadata: beginCell().endCell(),
            kindsCount: 0,
            convertEnabled: false,
            kinds: [],
            recipes: [],
        })
        .address;                                   // never deployed
    val hotCert = makeCert(env, FAR_FUTURE, ghost);
    var tree: map<address, AirdropLeaf> = [];
    tree.set(env.alice.address, leafOf(amounts1(EGG, 5 * ONE)));
    val voucher = makeVoucherWith(
        env,
        env.hot.privateKey,
        hotCert,
        1,
        treeRoot(tree),
        ghost,
    );
    val payload = claimPayload(voucher, fullProof(tree));
    var balances: map<uint32, coins> = [];
    balances.set(EGG, 3 * ONE);
    val w = MultiWallet.fromStorage({
        ownerAddress: env.alice.address,
        minterAddress: ghost,
        certKey: env.cold.publicKey,
        balances,
        claim: emptyClaimState().toCell(),
    });
    val deployMsg = createMessage({
        bounce: false,
        value: grams("1"),
        dest: {
            workchain: BASECHAIN,
            stateInit: w.stateInit!,
            toShard: w.toShard,
        },
        body: TopUpGrams {},
    });
    expect(net.send(env.alice.address, deployMsg)).toHaveAllSuccessfulTxs();
    val res = w.sendAskToBurn(
        env.alice.address,
        0,
        EGG,
        ONE,
        env.alice.address,
        payload,
        { value: grams("0.6") },
    );
    expect(res).toHaveFailedTx<ClaimReserve>({ from: w.address, exitCode: Errors.NotValidWallet });
    expect(w.getClaimState().pendingId).toEqual(0); // unlocked by the bounce
    expect(kindBalance(w, EGG)).toEqual(3 * ONE);
    expect(w.getClaimed(EGG)).toEqual(0);
}

// ---------------------------------------------------------------- fees with a claim: no half-done state

fun claimOutcomeOk(env: Env, value: coins): bool {
    val before = kindBalance(walletOf(env, env.carol.address), EGG);
    var tree: map<address, AirdropLeaf> = [];
    tree.set(env.alice.address, leafOf(amounts1(EGG, 1000 * ONE)));
    val res = claimTransfer(
        env,
        env.alice.address,
        EGG,
        ONE,
        env.carol.address,
        payloadFor(env, tree, 1),
        value,
    );
    val after = kindBalance(walletOf(env, env.carol.address), EGG);
    if (after == before + ONE) {
        expect(res).toHaveAllSuccessfulTxs();
        return true;
    }
    return false;
}

get fun `test cap: claim path with any attached value - either rejected up front or fully done`() {
    val env = setupEnv();
    var v = 10000000;
    var okCount = 0;
    var rejected = 0;
    while (v <= 300000000) {
        val a = walletOf(env, env.alice.address);
        val claimedBefore = testing.isDeployed(a.address) ? a.getClaimed(EGG) : 0;
        val ok = claimOutcomeOk(env, v);
        if (ok) {
            okCount += 1;
        } else {
            rejected += 1;
            // rejected up front: no reservation happened, nothing is locked
            if (testing.isDeployed(a.address)) {
                expect(a.getClaimState().pendingId).toEqual(0);
            }
            expect(supplyOf(env, EGG)).toEqual(claimedBefore);
        }
        v += 10000000;
    }
    expect(okCount).toBeGreater(0);
    expect(rejected).toBeGreater(0);
}
