import "@stdlib/exotic-cells"
import "@acton/boc"
import "@acton/build"
import "@acton/crypto"
import "@acton/fs"
import "@acton/io"
import "@acton/emulation/network"
import "@acton/emulation/testing"
import "@acton/testing/expect"
import "@contracts/errors"
import "@contracts/messages"
import "@contracts/storage"
import "@contracts/utils"
import "@wrappers/MultiMinter.gen"
import "@wrappers/MultiWallet.gen"
import "test-utils"

// Sends a transfer that carries the claim payload; also deploys the sender's wallet if it does not exist yet
// (a mintless user has no wallet before the first transfer: the StateInit travels with the message).
fun claimTransfer(
    env: Env,
    owner: address,
    kindId: uint32,
    amount: coins,
    to: address,
    payload: cell?,
    value: coins = 600000000,
): SendResultList {
    val deployDest = calcDeployedWallet(
        owner,
        env.minter.address,
        env.cold.publicKey,
        build("MultiWallet"),
    );
    val msg = createMessage({
        bounce: true,
        value,
        dest: deployDest,
        body: AskToTransfer {
            queryId: 0,
            kindId,
            amount,
            transferRecipient: to,
            sendExcessesTo: owner,
            customPayload: payload,
            forwardTonAmount: 0,
            forwardPayload: beginCell().storeUint(0, 1).toSlice(),
        },
    });
    return net.send(owner, msg);
}

fun oneLeafTree(env: Env, aliceAmounts: map<uint32, coins>): map<address, AirdropLeaf> {
    var tree: map<address, AirdropLeaf> = [];
    tree.set(env.alice.address, leafOf(aliceAmounts));
    tree.set(env.bob.address, leafOf(amounts1(EGG, 7 * ONE)));
    return tree;
}

fun payloadFor(env: Env, tree: map<address, AirdropLeaf>, epoch: uint32): cell {
    return claimPayload(makeVoucher(env, epoch, treeRoot(tree)), fullProof(tree));
}

// ---------------------------------------------------------------- happy path

get fun `test claim: first transfer deploys the wallet and credits every kind of the leaf`() {
    val env = setupEnv();
    val tree = oneLeafTree(env, amounts2(EGG, 100 * ONE, GOLD, 3 * ONE));
    val res = claimTransfer(
        env,
        env.alice.address,
        EGG,
        10 * ONE,
        env.bob.address,
        payloadFor(env, tree, 1),
    );
    expect(res).toHaveAllSuccessfulTxs();
    val a = walletOf(env, env.alice.address);
    expect(kindBalance(a, EGG)).toEqual(90 * ONE);
    expect(kindBalance(a, GOLD)).toEqual(3 * ONE);
    expect(a.getClaimed(EGG)).toEqual(100 * ONE);
    expect(a.getClaimed(GOLD)).toEqual(3 * ONE);
    expect(a.getClaimState().epoch).toEqual(1);
    expect(a.getClaimState().root).toEqual(treeRoot(tree));
    expect(kindBalance(walletOf(env, env.bob.address), EGG)).toEqual(10 * ONE);
    // the minter was not involved at all (no hot-spot contract on the claim path)
    expect(res).toNotHaveTx({ to: env.minter.address });
}

get fun `test claim: new epoch credits only the delta, replay of the same payload credits nothing`() {
    val env = setupEnv();
    val tree1 = oneLeafTree(env, amounts2(EGG, 100 * ONE, GOLD, 3 * ONE));
    expect(
        claimTransfer(
            env,
            env.alice.address,
            EGG,
            10 * ONE,
            env.bob.address,
            payloadFor(env, tree1, 1),
        ),
    ).toHaveAllSuccessfulTxs();
    var amounts = amounts2(EGG, 150 * ONE, GOLD, 3 * ONE);
    amounts.set(OBSIDIAN, 1 * ONE);
    val tree2 = oneLeafTree(env, amounts);
    val p2 = payloadFor(env, tree2, 2);
    expect(
        transferKind(
            env,
            env.alice.address,
            EGG,
            1,
            env.bob.address,
            p2,
        ),
    ).toHaveAllSuccessfulTxs();
    val a = walletOf(env, env.alice.address);
    expect(kindBalance(a, EGG)).toEqual(90 * ONE + 50 * ONE - 1); // +50 delta, -1 unit sent
    expect(kindBalance(a, GOLD)).toEqual(3 * ONE);
    expect(kindBalance(a, OBSIDIAN)).toEqual(1 * ONE);
    // replay the very same payload (wallets re-send it on every transfer): no new tokens
    expect(
        transferKind(
            env,
            env.alice.address,
            EGG,
            1,
            env.bob.address,
            p2,
        ),
    ).toHaveAllSuccessfulTxs();
    expect(kindBalance(a, EGG)).toEqual(140 * ONE - 2);
    expect(kindBalance(a, OBSIDIAN)).toEqual(1 * ONE);
    expect(a.getClaimed(EGG)).toEqual(150 * ONE);
}

get fun `test claim: after a voucher the wallet caches the root, later proofs need no voucher`() {
    val env = setupEnv();
    val tree = oneLeafTree(env, amounts1(EGG, 100 * ONE));
    expect(
        claimTransfer(
            env,
            env.alice.address,
            EGG,
            ONE,
            env.bob.address,
            payloadFor(env, tree, 1),
        ),
    ).toHaveAllSuccessfulTxs();
    val noVoucher = claimPayload(null, fullProof(tree));
    expect(
        transferKind(
            env,
            env.alice.address,
            EGG,
            ONE,
            env.bob.address,
            noVoucher,
        ),
    ).toHaveAllSuccessfulTxs();
    expect(kindBalance(walletOf(env, env.alice.address), EGG)).toEqual(98 * ONE);
}

get fun `test claim: works inside a batch and inside a burn`() {
    val env = setupEnv();
    val tree = oneLeafTree(env, amounts2(EGG, 100 * ONE, GOLD, 5 * ONE));
    val a = walletOf(env, env.alice.address);
    val deployDest = calcDeployedWallet(
        env.alice.address,
        env.minter.address,
        env.cold.publicKey,
        build("MultiWallet"),
    );
    val batchMsg = createMessage({
        bounce: true,
        value: 800000000,
        dest: deployDest,
        body: AskToTransferBatch {
            queryId: 0,
            items: amounts2(EGG, 30 * ONE, GOLD, 2 * ONE),
            transferRecipient: env.bob.address,
            sendExcessesTo: env.alice.address,
            customPayload: payloadFor(env, tree, 1),
            forwardTonAmount: 0,
            forwardPayload: beginCell().storeUint(0, 1).toSlice(),
        },
    });
    expect(net.send(env.alice.address, batchMsg)).toHaveAllSuccessfulTxs();
    expect(kindBalance(a, EGG)).toEqual(70 * ONE);
    expect(kindBalance(a, GOLD)).toEqual(3 * ONE);
    expect(kindBalance(walletOf(env, env.bob.address), GOLD)).toEqual(2 * ONE);
    // claim inside a burn
    val amounts = amounts2(EGG, 200 * ONE, GOLD, 5 * ONE);
    val tree2 = oneLeafTree(env, amounts);
    val res = a.sendAskToBurn(
        env.alice.address,
        0,
        EGG,
        10 * ONE,
        env.alice.address,
        payloadFor(env, tree2, 2),
        { value: grams("0.5") },
    );
    expect(res).toHaveAllSuccessfulTxs();
    expect(kindBalance(a, EGG)).toEqual(70 * ONE + 100 * ONE - 10 * ONE);
}

get fun `test claim: soulbound kind can be claimed but not transferred`() {
    val env = setupEnv();
    val tree = oneLeafTree(env, amounts2(EGG, 5 * ONE, BADGE, 1));
    expect(
        claimTransfer(
            env,
            env.alice.address,
            EGG,
            ONE,
            env.bob.address,
            payloadFor(env, tree, 1),
        ),
    ).toHaveAllSuccessfulTxs();
    val a = walletOf(env, env.alice.address);
    expect(kindBalance(a, BADGE)).toEqual(1);
    expect(
        transferKind(env, env.alice.address, BADGE, 1, env.bob.address),
    ).toHaveFailedTx<AskToTransfer>({
        from: env.alice.address,
        to: a.address,
        exitCode: Errors.Soulbound,
    });
}

// ---------------------------------------------------------------- rejected claims

get fun `test claim: voucher with an old epoch or a different root for the same epoch is rejected`() {
    val env = setupEnv();
    val tree = oneLeafTree(env, amounts1(EGG, 100 * ONE));
    expect(
        claimTransfer(
            env,
            env.alice.address,
            EGG,
            ONE,
            env.bob.address,
            payloadFor(env, tree, 5),
        ),
    ).toHaveAllSuccessfulTxs();
    val a = walletOf(env, env.alice.address);
    // stale epoch (4 < 5)
    expect(
        transferKind(
            env,
            env.alice.address,
            EGG,
            1,
            env.bob.address,
            payloadFor(env, tree, 4),
        ),
    ).toHaveFailedTx<AskToTransfer>({
        from: env.alice.address,
        to: a.address,
        exitCode: Errors.VoucherStaleEpoch,
    });
    // same epoch, other root (another tree signed for epoch 5)
    val other = oneLeafTree(env, amounts1(EGG, 999 * ONE));
    expect(
        transferKind(
            env,
            env.alice.address,
            EGG,
            1,
            env.bob.address,
            payloadFor(env, other, 5),
        ),
    ).toHaveFailedTx<AskToTransfer>({
        from: env.alice.address,
        to: a.address,
        exitCode: Errors.VoucherRootMismatch,
    });
    expect(kindBalance(a, EGG)).toEqual(99 * ONE);
}

get fun `test claim: forged signatures are rejected (hot key, cold cert, other minter)`() {
    val env = setupEnv();
    val tree = oneLeafTree(env, amounts1(EGG, 100 * ONE));
    val root = treeRoot(tree);
    val proof = fullProof(tree);
    val good = makeCert(env, FAR_FUTURE, env.minter.address);
    // 1) voucher signed by an unauthorised key (not the certified hot key)
    val attacker = keyPairFromSeedNumber(666);
    val v1 = makeVoucherWith(
        env,
        attacker.privateKey,
        good,
        1,
        root,
        env.minter.address,
    );
    expect(
        claimTransfer(
            env,
            env.alice.address,
            EGG,
            1,
            env.bob.address,
            claimPayload(v1, proof),
        ),
    ).toHaveFailedTx<AskToTransfer>({
        from: env.alice.address,
        exitCode: Errors.VoucherBadSignature,
    });
    // 2) the attacker certifies themselves with their own key (cert not signed by the cold key)
    val selfCertBody = beginCell()
        .storeUint(attacker.publicKey, 256)
        .storeUint(FAR_FUTURE, 32)
        .storeAddress(env.minter.address)
        .endCell();
    val selfCert = Cert {
        signerKey: attacker.publicKey,
        validUntil: FAR_FUTURE,
        signature: crypto.sign(attacker.privateKey, selfCertBody) as bits512,
    }.toCell();
    val v2 = makeVoucherWith(
        env,
        attacker.privateKey,
        selfCert,
        1,
        root,
        env.minter.address,
    );
    expect(
        claimTransfer(
            env,
            env.alice.address,
            EGG,
            1,
            env.bob.address,
            claimPayload(v2, proof),
        ),
    ).toHaveFailedTx<AskToTransfer>({
        from: env.alice.address,
        exitCode: Errors.CertBadSignature,
    });
    // 3) a valid voucher/cert of ANOTHER deployment (other minter address) cannot be replayed here
    val otherMinter = env.bob.address;
    val v3 = makeVoucherWith(
        env,
        env.hot.privateKey,
        makeCert(env, FAR_FUTURE, otherMinter),
        1,
        root,
        otherMinter,
    );
    expect(
        claimTransfer(
            env,
            env.alice.address,
            EGG,
            1,
            env.bob.address,
            claimPayload(v3, proof),
        ),
    ).toHaveFailedTx<AskToTransfer>({
        from: env.alice.address,
        exitCode: Errors.CertBadSignature,
    });
    // 4) tampered voucher: fields changed after signing
    val signedFor = beginCell()
        .storeUint(1, 32)
        .storeUint(root, 256)
        .storeAddress(env.minter.address)
        .endCell();
    val v4 = Voucher {
        epoch: 1,
        root: root + 1,
        signature: crypto.sign(env.hot.privateKey, signedFor) as bits512,
        cert: good,
    }.toCell();
    expect(
        claimTransfer(
            env,
            env.alice.address,
            EGG,
            1,
            env.bob.address,
            claimPayload(v4, proof),
        ),
    ).toHaveFailedTx<AskToTransfer>({
        from: env.alice.address,
        exitCode: Errors.VoucherBadSignature,
    });
    // 5) correctly signed voucher for another root, but the proof is for this tree
    val v5 = makeVoucher(env, 1, root + 1);
    expect(
        claimTransfer(
            env,
            env.alice.address,
            EGG,
            1,
            env.bob.address,
            claimPayload(v5, proof),
        ),
    ).toHaveFailedTx<AskToTransfer>({
        from: env.alice.address,
        exitCode: Errors.ProofRootMismatch,
    });
    expect(kindBalance(walletOf(env, env.alice.address), EGG)).toEqual(0);
}

get fun `test claim: expired cert is rejected, cached root keeps working afterwards`() {
    val env = setupEnv();
    testing.setNow(1800000000);
    val tree = oneLeafTree(env, amounts1(EGG, 100 * ONE));
    val root = treeRoot(tree);
    // cert valid for 1 hour
    val shortCert = makeCert(env, 1800003600, env.minter.address);
    val v = makeVoucherWith(
        env,
        env.hot.privateKey,
        shortCert,
        1,
        root,
        env.minter.address,
    );
    expect(
        claimTransfer(
            env,
            env.alice.address,
            EGG,
            ONE,
            env.bob.address,
            claimPayload(v, fullProof(tree)),
        ),
    ).toHaveAllSuccessfulTxs();
    testing.setNow(1800010000); // cert expired
    val tree2 = oneLeafTree(env, amounts1(EGG, 200 * ONE));
    val v2 = makeVoucherWith(
        env,
        env.hot.privateKey,
        shortCert,
        2,
        treeRoot(tree2),
        env.minter.address,
    );
    expect(
        transferKind(
            env,
            env.alice.address,
            EGG,
            1,
            env.bob.address,
            claimPayload(v2, fullProof(tree2)),
        ),
    ).toHaveFailedTx<AskToTransfer>({
        from: env.alice.address,
        exitCode: Errors.CertExpired,
    });
    // an old signed voucher for the cached epoch still works (nothing new is trusted)
    expect(
        transferKind(
            env,
            env.alice.address,
            EGG,
            1,
            env.bob.address,
            claimPayload(v, fullProof(tree)),
        ),
    ).toHaveAllSuccessfulTxs();
    expect(kindBalance(walletOf(env, env.alice.address), EGG)).toEqual(100 * ONE - ONE - 1);
}

get fun `test claim: leaf of another user, missing leaf, wrong tree are rejected`() {
    val env = setupEnv();
    val tree = oneLeafTree(
        env,
        amounts1(EGG, 100 * ONE),
    ); // alice and bob are in the tree, carol is not
    val p = payloadFor(env, tree, 1);
    // carol is not in the tree
    expect(
        claimTransfer(
            env,
            env.carol.address,
            EGG,
            1,
            env.bob.address,
            p,
        ),
    ).toHaveFailedTx<AskToTransfer>({
        from: env.carol.address,
        exitCode: Errors.LeafNotFound,
    });
    // a non-owner cannot trigger alice's claim by sending to her wallet
    expect(
        claimTransfer(
            env,
            env.alice.address,
            EGG,
            1,
            env.bob.address,
            p,
        ),
    ).toHaveAllSuccessfulTxs();
    val a = walletOf(env, env.alice.address);
    val res = a.sendAskToTransfer(
        env.bob.address,
        0,
        EGG,
        1,
        env.bob.address,
        null,
        p,
        0,
        inlineEmpty(),
        { value: TRANSFER_VALUE },
    );
    expect(res).toHaveFailedTx<AskToTransfer>({ from: env
            .bob
            .address, to: a.address, exitCode: Errors.NotOwner });
    // proof of a different tree than the voucher root
    val other = oneLeafTree(env, amounts1(EGG, 5 * ONE));
    val mixed = claimPayload(makeVoucher(env, 2, treeRoot(tree)), fullProof(other));
    expect(
        transferKind(
            env,
            env.alice.address,
            EGG,
            1,
            env.bob.address,
            mixed,
        ),
    ).toHaveFailedTx<AskToTransfer>({
        from: env.alice.address,
        exitCode: Errors.ProofRootMismatch,
    });
}

get fun `test claim: not started and expired leaves are rejected`() {
    val env = setupEnv();
    testing.setNow(1800000000);
    var tree: map<address, AirdropLeaf> = [];
    tree.set(
        env.alice.address,
        AirdropLeaf {
            startFrom: 1900000000,
            expiredAt: FAR_FUTURE,
            amounts: amounts1(EGG, ONE),
        },
    );
    tree.set(
        env.bob.address,
        AirdropLeaf {
            startFrom: 0,
            expiredAt: 1700000000,
            amounts: amounts1(EGG, ONE),
        },
    );
    val p = payloadFor(env, tree, 1);
    expect(
        claimTransfer(
            env,
            env.alice.address,
            EGG,
            1,
            env.carol.address,
            p,
        ),
    ).toHaveFailedTx<AskToTransfer>({
        from: env.alice.address,
        exitCode: Errors.ClaimNotStarted,
    });
    expect(
        claimTransfer(
            env,
            env.bob.address,
            EGG,
            1,
            env.carol.address,
            p,
        ),
    ).toHaveFailedTx<AskToTransfer>({
        from: env.bob.address,
        exitCode: Errors.ClaimExpired,
    });
    testing.setNow(1950000000);
    expect(
        claimTransfer(
            env,
            env.alice.address,
            EGG,
            1,
            env.carol.address,
            payloadFor(env, tree, 2),
        ),
    ).toHaveAllSuccessfulTxs();
}

get fun `test claim: a decreased cumulative amount is ignored and never blocks the user`() {
    val env = setupEnv();
    val tree = oneLeafTree(env, amounts2(EGG, 100 * ONE, GOLD, 5 * ONE));
    expect(
        claimTransfer(
            env,
            env.alice.address,
            EGG,
            ONE,
            env.bob.address,
            payloadFor(env, tree, 1),
        ),
    ).toHaveAllSuccessfulTxs();
    // next epoch the backend (by mistake) publishes smaller numbers and drops GOLD from the leaf
    val bad = oneLeafTree(env, amounts1(EGG, 60 * ONE));
    expect(
        transferKind(
            env,
            env.alice.address,
            EGG,
            ONE,
            env.bob.address,
            payloadFor(env, bad, 2),
        ),
    ).toHaveAllSuccessfulTxs();
    val a = walletOf(env, env.alice.address);
    expect(kindBalance(a, EGG)).toEqual(98 * ONE);
    expect(kindBalance(a, GOLD)).toEqual(5 * ONE);
    expect(a.getClaimed(EGG)).toEqual(100 * ONE);
}

get fun `test claim: atomic - a failing transfer also reverts the claim`() {
    val env = setupEnv();
    mintOk(env, EGG, ONE, env.alice.address); // wallet exists
    val tree = oneLeafTree(env, amounts1(EGG, 5 * ONE));
    val a = walletOf(env, env.alice.address);
    // wants to send 10 EGG, has 1 + claims 5 = 6
    val res = transferKind(
        env,
        env.alice.address,
        EGG,
        10 * ONE,
        env.bob.address,
        payloadFor(env, tree, 1),
    );
    expect(res).toHaveFailedTx<AskToTransfer>({ from: env
            .alice
            .address, to: a.address, exitCode: Errors.BalanceError });
    expect(kindBalance(a, EGG)).toEqual(ONE);
    expect(a.getClaimed(EGG)).toEqual(0);
    expect(a.getClaimState().epoch).toEqual(0);
    // sending what is available after the claim works
    expect(
        transferKind(
            env,
            env.alice.address,
            EGG,
            6 * ONE,
            env.bob.address,
            payloadFor(env, tree, 1),
        ),
    ).toHaveAllSuccessfulTxs();
    expect(kindBalance(a, EGG)).toEqual(0);
}

get fun `test claim: garbage custom payload is rejected`() {
    val env = setupEnv();
    val a = mintOk(env, EGG, ONE, env.alice.address);
    val garbage = beginCell().storeUint(0x12345678, 32).storeUint(1, 1).endCell();
    expect(
        transferKind(
            env,
            env.alice.address,
            EGG,
            1,
            env.bob.address,
            garbage,
        ),
    ).toHaveFailedTx<AskToTransfer>({
        from: env.alice.address,
        to: a.address,
        exitCode: Errors.InvalidOp,
    });
    val truncated = beginCell().storeUint(0xf51c6557, 32).endCell();
    expect(
        transferKind(
            env,
            env.alice.address,
            EGG,
            1,
            env.bob.address,
            truncated,
        ),
    ).toHaveFailedTx<AskToTransfer>({
        from: env.alice.address,
        to: a.address,
        exitCode: 9,
    });
}

get fun `test claim: balance overflow past 2^120 reverts the whole transaction`() {
    val env = setupEnv();
    val nearMax = (1 << 120) - 10;
    mintOk(env, OBSIDIAN, nearMax, env.alice.address);
    val tree = oneLeafTree(env, amounts1(OBSIDIAN, 100));
    val a = walletOf(env, env.alice.address);
    val res = transferKind(
        env,
        env.alice.address,
        OBSIDIAN,
        1,
        env.bob.address,
        payloadFor(env, tree, 1),
    );
    expect(res).toHaveFailedTx<AskToTransfer>({ from: env
            .alice
            .address, to: a.address, exitCode: 5 });
    expect(kindBalance(a, OBSIDIAN)).toEqual(nearMax);
    expect(a.getClaimed(OBSIDIAN)).toEqual(0);
}

get fun `test claim: gas with many kinds in one leaf`() {
    val env = setupEnv();
    var amounts: map<uint32, coins> = [];
    var i = 0;
    while (i < 40) {
        amounts.set(100 + i, ONE);
        i += 1;
    }
    amounts.set(EGG, 5 * ONE);
    val tree = oneLeafTree(env, amounts);
    val res = claimTransfer(
        env,
        env.alice.address,
        EGG,
        ONE,
        env.bob.address,
        payloadFor(env, tree, 1),
        2000000000,
    );
    expect(res).toHaveAllSuccessfulTxs();
    val a = walletOf(env, env.alice.address);
    expect(kindBalance(a, 139)).toEqual(ONE);
    expect(kindBalance(a, EGG)).toEqual(4 * ONE);
    val gas = res.getUsedGas<AskToTransfer>({ to: a.address });
    println("claim of 41 kinds + transfer + wallet deploy: gas =", gas);
}

get fun `test claim: the largest possible leaf (all kinds) fits into the 1M gas limit`() {
    val env = setupEnv(); // 5 kinds registered
    var amounts: map<uint32, coins> = [];
    amounts.set(EGG, 5 * ONE);
    amounts.set(GOLD, ONE);
    amounts.set(OBSIDIAN, ONE);
    amounts.set(COCOON, 3);
    amounts.set(BADGE, 1);
    var i = 0;
    while (i < MAX_KINDS - 5) {
        val k = 7000 + i;
        expect(registerKind(env, k, 0, 9)).toHaveAllSuccessfulTxs();
        amounts.set(k, 123456789 + i);
        i += 1;
    }
    expect(env.minter.getMinterData().kindsCount).toEqual(MAX_KINDS);
    val tree = oneLeafTree(env, amounts);
    val res = claimTransfer(
        env,
        env.alice.address,
        EGG,
        ONE,
        env.bob.address,
        payloadFor(env, tree, 1),
        5000000000,
    );
    expect(res).toHaveAllSuccessfulTxs();
    val a = walletOf(env, env.alice.address);
    expect(kindBalance(a, 7000 + MAX_KINDS - 6)).toEqual(123456789 + MAX_KINDS - 6);
    val gas = res.getUsedGas<AskToTransfer>({ to: a.address });
    println("claim of ALL", MAX_KINDS, "kinds + transfer + wallet deploy: gas =", gas);
    expect(gas).toBeLess(700000);
    // the next claim of the same wallet (all kinds grow again) must also fit
    var amounts2: map<uint32, coins> = [];
    amounts2.set(EGG, 6 * ONE);
    i = 0;
    while (i < MAX_KINDS - 5) {
        amounts2.set(7000 + i, 223456789 + i);
        i += 1;
    }
    amounts2.set(GOLD, 2 * ONE);
    amounts2.set(OBSIDIAN, 2 * ONE);
    amounts2.set(COCOON, 4);
    amounts2.set(BADGE, 2);
    val tree2 = oneLeafTree(env, amounts2);
    val res2 = transferKind(
        env,
        env.alice.address,
        EGG,
        1,
        env.bob.address,
        payloadFor(env, tree2, 2),
        0,
        5000000000,
    );
    expect(res2).toHaveAllSuccessfulTxs();
    val gas2 = res2.getUsedGas<AskToTransfer>({ to: a.address });
    println("second claim of ALL kinds: gas =", gas2);
    expect(gas2).toBeLess(700000);
}

// ---------------------------------------------------------------- real pruned proof (generated by scripts/gen-pruned-proof.js)

get fun `test claim: a REAL pruned merkle proof from the backend works (tree of 200 addresses)`() {
    val env = setupEnv();
    val proof = boc.decode(fs.readBytes("tests/fixtures/pruned-proof.boc")!)!;
    var (s, isExotic) = proof.beginParseSpecial();
    assert (isExotic) throw 1000;
    s.skipBits(8);
    val root = s.loadUint(256);
    val payload = claimPayload(makeVoucher(env, 1, root), proof);
    val res = claimTransfer(
        env,
        env.alice.address,
        EGG,
        2 * ONE,
        env.bob.address,
        payload,
    );
    expect(res).toHaveAllSuccessfulTxs();
    val a = walletOf(env, env.alice.address);
    expect(kindBalance(a, EGG)).toEqual(10 * ONE);
    expect(kindBalance(a, GOLD)).toEqual(3 * ONE);
    expect(kindBalance(a, COCOON)).toEqual(5);
    // the same proof does not work for someone else: walking into a pruned branch aborts (cell underflow)
    val bobRes = claimTransfer(
        env,
        env.bob.address,
        EGG,
        1,
        env.alice.address,
        payload,
    );
    expect(bobRes).toHaveFailedTx<AskToTransfer>({ exitCode: 9 });
}
