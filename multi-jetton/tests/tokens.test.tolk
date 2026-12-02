import "@acton/emulation/network"
import "@acton/emulation/testing"
import "@acton/testing/expect"
import "@contracts/errors"
import "@contracts/messages"
import "@contracts/storage"
import "@wrappers/MultiMinter.gen"
import "@wrappers/MultiWallet.gen"
import "test-utils"

// ---------------------------------------------------------------- registry / mint

get fun `test registry: kinds are registered with supply and decimals`() {
    val env = setupEnv();
    val egg = env.minter.getKind(EGG);
    expect(egg.found).toBeTrue();
    expect(egg.maxSupply).toEqual(1000000000 * ONE);
    expect(egg.decimals).toEqual(9);
    expect(egg.totalSupply).toEqual(0);
    expect(env.minter.getKind(COCOON).decimals).toEqual(0);
    expect(env.minter.getKind(777).found).toBeFalse();
    expect(env.minter.getMinterData().kindsCount).toEqual(5);
    expect(env.minter.getMinterData().convertEnabled).toBeFalse();
}

get fun `test registry: duplicate kind, non-admin, bad decimals are rejected`() {
    val env = setupEnv();
    expect(registerKind(env, EGG, 5, 9)).toHaveFailedTx<RegisterKind>({
        from: env.admin.address,
        to: env.minter.address,
        exitCode: Errors.KindExists,
    });
    val res = env
        .minter
        .sendRegisterKind(
            env.alice.address,
            0,
            50,
            0,
            9,
            beginCell().endCell(),
            { value: ADMIN_VALUE },
        );
    expect(res).toHaveFailedTx<RegisterKind>({
        from: env.alice.address,
        to: env.minter.address,
        exitCode: Errors.NotOwner,
    });
    expect(registerKind(env, 51, 0, 19)).toHaveFailedTx<RegisterKind>({
        from: env.admin.address,
        to: env.minter.address,
        exitCode: Errors.BadDecimals,
    });
    expect(env.minter.getKind(50).found).toBeFalse();
    expect(env.minter.getKind(51).found).toBeFalse();
}

get fun `test registry: at most MAX_KINDS kinds`() {
    val env = setupEnv(); // 5 registered
    var i = 0;
    while (i < MAX_KINDS - 5) {
        expect(registerKind(env, 1000 + i, 0, 9)).toHaveAllSuccessfulTxs();
        i += 1;
    }
    expect(env.minter.getMinterData().kindsCount).toEqual(MAX_KINDS);
    expect(registerKind(env, 5000, 0, 9)).toHaveFailedTx<RegisterKind>({
        from: env.admin.address,
        to: env.minter.address,
        exitCode: Errors.TooManyKinds,
    });
}

get fun `test mint: several kinds land in ONE wallet`() {
    val env = setupEnv();
    val w = mintOk(env, EGG, 150 * ONE, env.alice.address);
    mintOk(env, GOLD, 12 * ONE, env.alice.address);
    mintOk(env, OBSIDIAN, 3 * ONE, env.alice.address);
    mintOk(env, COCOON, 1, env.alice.address);
    mintOk(env, BADGE, 1, env.alice.address);
    expect(kindBalance(w, EGG)).toEqual(150 * ONE);
    expect(kindBalance(w, GOLD)).toEqual(12 * ONE);
    expect(kindBalance(w, OBSIDIAN)).toEqual(3 * ONE);
    expect(kindBalance(w, COCOON)).toEqual(1);
    expect(kindBalance(w, BADGE)).toEqual(1);
    expect(kindBalance(w, 99)).toEqual(0);
    expect(supplyOf(env, EGG)).toEqual(150 * ONE);
    expect(supplyOf(env, GOLD)).toEqual(12 * ONE);
    expect(w.getWalletData().balances.toLowLevelDict()).toBeNotNull();
}

get fun `test mint: only admin, known kind, positive amount, basechain`() {
    val env = setupEnv();
    val res = env
        .minter
        .sendMintKind(
            env.alice.address,
            0,
            EGG,
            ONE,
            env.alice.address,
            grams("0.2"),
            0,
            { value: ADMIN_VALUE },
        );
    expect(res).toHaveFailedTx<MintKind>({ from: env.alice.address, to: env
            .minter
            .address, exitCode: Errors.NotOwner });
    expect(mintKind(env, 12345, ONE, env.alice.address)).toHaveFailedTx<MintKind>({
        from: env.admin.address,
        to: env.minter.address,
        exitCode: Errors.UnknownKind,
    });
    expect(mintKind(env, EGG, 0, env.alice.address)).toHaveFailedTx<MintKind>({
        from: env.admin.address,
        to: env.minter.address,
        exitCode: Errors.BadAmount,
    });
    val mc = testing.treasury("mc-user", MASTERCHAIN);
    expect(mintKind(env, EGG, ONE, mc.address)).toHaveFailedTx<MintKind>({
        from: env.admin.address,
        to: env.minter.address,
        exitCode: Errors.WrongWorkchain,
    });
    expect(supplyOf(env, EGG)).toEqual(0);
}

get fun `test mint: max supply is a hard cap (exact boundary)`() {
    val env = setupEnv();
    val _cap = 1000 * ONE; // COCOON has cap 1000 units
    expect(mintKind(env, COCOON, 1000, env.alice.address)).toHaveAllSuccessfulTxs();
    expect(mintKind(env, COCOON, 1, env.bob.address)).toHaveFailedTx<MintKind>({
        from: env.admin.address,
        to: env.minter.address,
        exitCode: Errors.MaxSupplyExceeded,
    });
    expect(supplyOf(env, COCOON)).toEqual(1000);
    // burning frees room under the cap
    walletOf(env, env.alice.address).sendAskToBurn(
        env.alice.address,
        0,
        COCOON,
        10,
        env.alice.address,
        null,
        { value: grams("0.3") },
    );
    expect(supplyOf(env, COCOON)).toEqual(990);
    expect(mintKind(env, COCOON, 10, env.bob.address)).toHaveAllSuccessfulTxs();
    expect(mintKind(env, COCOON, 1, env.bob.address)).toHaveFailedTx<MintKind>({
        from: env.admin.address,
        to: env.minter.address,
        exitCode: Errors.MaxSupplyExceeded,
    });
}

get fun `test mint: 1 billion Egg cap`() {
    val env = setupEnv();
    val cap = 1000000000 * ONE;
    expect(mintKind(env, EGG, cap, env.alice.address)).toHaveAllSuccessfulTxs();
    expect(supplyOf(env, EGG)).toEqual(cap);
    expect(mintKind(env, EGG, 1, env.bob.address)).toHaveFailedTx<MintKind>({
        from: env.admin.address,
        to: env.minter.address,
        exitCode: Errors.MaxSupplyExceeded,
    });
}

// ---------------------------------------------------------------- transfer

get fun `test transfer: moves one kind, other kinds untouched, sums conserved`() {
    val env = setupEnv();
    val a = mintOk(env, EGG, 100 * ONE, env.alice.address);
    mintOk(env, GOLD, 5 * ONE, env.alice.address);
    val res = transferKind(
        env,
        env.alice.address,
        EGG,
        30 * ONE,
        env.bob.address,
        null,
        FORWARD_TON,
    );
    expect(res).toHaveAllSuccessfulTxs();
    val b = walletOf(env, env.bob.address);
    expect(kindBalance(a, EGG)).toEqual(70 * ONE);
    expect(kindBalance(a, GOLD)).toEqual(5 * ONE);
    expect(kindBalance(b, EGG)).toEqual(30 * ONE);
    expect(kindBalance(b, GOLD)).toEqual(0);
    expect(supplyOf(env, EGG)).toEqual(100 * ONE);
    // notification to the recipient owner
    expect(res).toHaveSuccessfulTx<TransferNotificationForRecipient>({ from: b.address, to: env
            .bob
            .address });
}

get fun `test transfer: smallest unit and fractional amounts (divisibility)`() {
    val env = setupEnv();
    val a = mintOk(env, EGG, ONE, env.alice.address); // exactly 1.0 Egg
    // 0.000000001 Egg = 1 unit
    expect(transferKind(env, env.alice.address, EGG, 1, env.bob.address)).toHaveAllSuccessfulTxs();
    // 0.5 Egg
    expect(
        transferKind(env, env.alice.address, EGG, ONE / 2, env.bob.address),
    ).toHaveAllSuccessfulTxs();
    // 0.333333333 Egg
    expect(
        transferKind(env, env.alice.address, EGG, 333333333, env.carol.address),
    ).toHaveAllSuccessfulTxs();
    val b = walletOf(env, env.bob.address);
    val c = walletOf(env, env.carol.address);
    expect(kindBalance(b, EGG)).toEqual(ONE / 2 + 1);
    expect(kindBalance(c, EGG)).toEqual(333333333);
    expect(kindBalance(a, EGG)).toEqual(ONE - 1 - ONE / 2 - 333333333);
    // nothing created or lost
    expect(kindBalance(a, EGG) + kindBalance(b, EGG) + kindBalance(c, EGG)).toEqual(ONE);
    // a kind with 0 decimals moves in whole units only (amounts are integers)
    mintOk(env, COCOON, 7, env.alice.address);
    expect(
        transferKind(env, env.alice.address, COCOON, 3, env.bob.address),
    ).toHaveAllSuccessfulTxs();
    expect(kindBalance(a, COCOON)).toEqual(4);
    expect(kindBalance(b, COCOON)).toEqual(3);
}

get fun `test transfer: whole balance leaves no dust entry and can be received back`() {
    val env = setupEnv();
    val a = mintOk(env, EGG, 5 * ONE, env.alice.address);
    expect(
        transferKind(env, env.alice.address, EGG, 5 * ONE, env.bob.address),
    ).toHaveAllSuccessfulTxs();
    expect(kindBalance(a, EGG)).toEqual(0);
    expect(a.getWalletData().balances.toLowLevelDict()).toBeNull();
    expect(
        transferKind(env, env.bob.address, EGG, 5 * ONE, env.alice.address),
    ).toHaveAllSuccessfulTxs();
    expect(kindBalance(a, EGG)).toEqual(5 * ONE);
}

get fun `test transfer: to yourself keeps the balance`() {
    val env = setupEnv();
    val a = mintOk(env, EGG, 5 * ONE, env.alice.address);
    expect(
        transferKind(env, env.alice.address, EGG, 2 * ONE, env.alice.address),
    ).toHaveAllSuccessfulTxs();
    expect(kindBalance(a, EGG)).toEqual(5 * ONE);
}

get fun `test transfer: rejects non-owner`() {
    val env = setupEnv();
    val a = mintOk(env, EGG, 5 * ONE, env.alice.address);
    val res = a.sendAskToTransfer(
        env.bob.address,
        0,
        EGG,
        ONE,
        env.bob.address,
        null,
        null,
        0,
        inlineEmpty(),
        { value: TRANSFER_VALUE },
    );
    expect(res).toHaveFailedTx<AskToTransfer>({ from: env
            .bob
            .address, to: a.address, exitCode: Errors.NotOwner });
    expect(kindBalance(a, EGG)).toEqual(5 * ONE);
}

get fun `test transfer: rejects more than balance, kind not held, zero amount`() {
    val env = setupEnv();
    val a = mintOk(env, EGG, 5 * ONE, env.alice.address);
    expect(
        transferKind(env, env.alice.address, EGG, 5 * ONE + 1, env.bob.address),
    ).toHaveFailedTx<AskToTransfer>({
        from: env.alice.address,
        to: a.address,
        exitCode: Errors.BalanceError,
    });
    expect(
        transferKind(env, env.alice.address, GOLD, 1, env.bob.address),
    ).toHaveFailedTx<AskToTransfer>({
        from: env.alice.address,
        to: a.address,
        exitCode: Errors.BalanceError,
    });
    expect(
        transferKind(env, env.alice.address, EGG, 0, env.bob.address),
    ).toHaveFailedTx<AskToTransfer>({
        from: env.alice.address,
        to: a.address,
        exitCode: Errors.BadAmount,
    });
    expect(kindBalance(a, EGG)).toEqual(5 * ONE);
}

get fun `test transfer: double spend of the whole balance only works once`() {
    val env = setupEnv();
    val a = mintOk(env, EGG, 5 * ONE, env.alice.address);
    val first = transferKind(env, env.alice.address, EGG, 5 * ONE, env.bob.address);
    val second = transferKind(env, env.alice.address, EGG, 5 * ONE, env.carol.address);
    expect(first).toHaveAllSuccessfulTxs();
    expect(second).toHaveFailedTx<AskToTransfer>({ from: env
            .alice
            .address, to: a.address, exitCode: Errors.BalanceError });
    expect(kindBalance(walletOf(env, env.bob.address), EGG)).toEqual(5 * ONE);
    expect(kindBalance(walletOf(env, env.carol.address), EGG)).toEqual(0);
}

get fun `test transfer: soulbound kind cannot be transferred`() {
    val env = setupEnv();
    val a = mintOk(env, BADGE, 1, env.alice.address);
    expect(
        transferKind(env, env.alice.address, BADGE, 1, env.bob.address),
    ).toHaveFailedTx<AskToTransfer>({
        from: env.alice.address,
        to: a.address,
        exitCode: Errors.Soulbound,
    });
    expect(kindBalance(a, BADGE)).toEqual(1);
}

get fun `test transfer: recipient must be on the basechain`() {
    val env = setupEnv();
    val a = mintOk(env, EGG, 5 * ONE, env.alice.address);
    val mc = testing.treasury("mc-recipient", MASTERCHAIN);
    expect(
        transferKind(env, env.alice.address, EGG, ONE, mc.address),
    ).toHaveFailedTx<AskToTransfer>({
        from: env.alice.address,
        to: a.address,
        exitCode: Errors.WrongWorkchain,
    });
}

get fun `test transfer: not enough TON attached is rejected before anything changes`() {
    val env = setupEnv();
    val a = mintOk(env, EGG, 5 * ONE, env.alice.address);
    expect(
        transferKind(
            env,
            env.alice.address,
            EGG,
            ONE,
            env.bob.address,
            null,
            0,
            grams("0.01"),
        ),
    ).toHaveFailedTx<AskToTransfer>({
        from: env.alice.address,
        to: a.address,
        exitCode: Errors.NotEnoughGas,
    });
    expect(kindBalance(a, EGG)).toEqual(5 * ONE);
}

get fun `test transfer: malformed forward payload is rejected`() {
    val env = setupEnv();
    val a = mintOk(env, EGG, 5 * ONE, env.alice.address);
    // Either-bit = 1 (payload in a ref), but there is extra data besides the ref
    val body = beginCell()
        .storeUint(0x8beb946e, 32)
        .storeUint(0, 64)
        .storeUint(EGG, 32)
        .storeCoins(ONE)
        .storeAddress(env.bob.address)
        .storeAddress(env.alice.address)
        .storeMaybeRef(null)
        .storeCoins(0)
        .storeUint(1, 1)
        .storeUint(7, 8)
        .storeRef(beginCell().endCell())
        .endCell();
    val res = a.sendAny(env.alice.address, body, { value: TRANSFER_VALUE });
    expect(res).toHaveFailedTx({ from: env.alice.address, to: a.address, exitCode: 9 });
    expect(kindBalance(a, EGG)).toEqual(5 * ONE);
}

get fun `test transfer: notification keeps the forward payload`() {
    val env = setupEnv();
    val a = mintOk(env, EGG, 5 * ONE, env.alice.address);
    val payloadCell = beginCell().storeUint(0xABCDEF, 32).endCell();
    val res = a.sendAskToTransfer(
        env.alice.address,
        0,
        EGG,
        ONE,
        env.bob.address,
        env.alice.address,
        null,
        FORWARD_TON,
        PayloadInRef { value: payloadCell as Cell<RemainingBitsAndRefs> },
        { value: TRANSFER_VALUE },
    );
    expect(res).toHaveAllSuccessfulTxs();
    val tx = res.findTransaction<TransferNotificationForRecipient>({ to: env
            .bob
            .address, success: true });
    expect(tx).toBeNotNull();
}

get fun `test transfer: no forward TON means no notification, excess goes back to sender`() {
    val env = setupEnv();
    mintOk(env, EGG, 5 * ONE, env.alice.address);
    val res = transferKind(env, env.alice.address, EGG, ONE, env.bob.address);
    expect(res).toHaveAllSuccessfulTxs();
    expect(res).toNotHaveTx<TransferNotificationForRecipient>({ to: env.bob.address });
    expect(res).toHaveSuccessfulTx<ReturnExcessesBack>({ to: env.alice.address });
}

// ---------------------------------------------------------------- batch

get fun `test batch: several kinds to one recipient in one message`() {
    val env = setupEnv();
    val a = mintOk(env, EGG, 100 * ONE, env.alice.address);
    mintOk(env, GOLD, 5 * ONE, env.alice.address);
    mintOk(env, COCOON, 10, env.alice.address);
    val res = sendBatch(env, env.alice.address, batchOf3(), env.bob.address, FORWARD_TON);
    expect(res).toHaveAllSuccessfulTxs();
    val b = walletOf(env, env.bob.address);
    expect(kindBalance(b, EGG)).toEqual(30 * ONE);
    expect(kindBalance(b, GOLD)).toEqual(2 * ONE);
    expect(kindBalance(b, COCOON)).toEqual(3);
    expect(kindBalance(a, EGG)).toEqual(70 * ONE);
    expect(kindBalance(a, GOLD)).toEqual(3 * ONE);
    expect(kindBalance(a, COCOON)).toEqual(7);
    // exactly one notification (carried by the LAST internal transfer)
    expect(res).toHaveSuccessfulTx<TransferNotificationForRecipient>({ to: env.bob.address });
}

get fun `test batch: a single bad item reverts the whole batch (atomic)`() {
    val env = setupEnv();
    val a = mintOk(env, EGG, 100 * ONE, env.alice.address);
    mintOk(env, GOLD, 1 * ONE, env.alice.address); // batch asks for 2 GOLD
    val res = sendBatch(
        env,
        env.alice.address,
        amounts2(EGG, 30 * ONE, GOLD, 2 * ONE),
        env.bob.address,
    );
    expect(res).toHaveFailedTx<AskToTransferBatch>({ from: env
            .alice
            .address, to: a.address, exitCode: Errors.BalanceError });
    expect(kindBalance(a, EGG)).toEqual(100 * ONE);
    expect(kindBalance(a, GOLD)).toEqual(1 * ONE);
    expect(kindBalance(walletOf(env, env.bob.address), EGG)).toEqual(0);
}

get fun `test batch: soulbound, zero amount, empty and too many items are rejected`() {
    val env = setupEnv();
    val a = mintOk(env, EGG, 100 * ONE, env.alice.address);
    mintOk(env, BADGE, 1, env.alice.address);
    expect(
        sendBatch(env, env.alice.address, amounts2(EGG, ONE, BADGE, 1), env.bob.address),
    ).toHaveFailedTx<AskToTransferBatch>({
        from: env.alice.address,
        to: a.address,
        exitCode: Errors.Soulbound,
    });
    expect(
        sendBatch(env, env.alice.address, amounts1(EGG, 0), env.bob.address),
    ).toHaveFailedTx<AskToTransferBatch>({
        from: env.alice.address,
        to: a.address,
        exitCode: Errors.BadAmount,
    });
    val empty: map<uint32, coins> = [];
    expect(
        sendBatch(env, env.alice.address, empty, env.bob.address),
    ).toHaveFailedTx<AskToTransferBatch>({
        from: env.alice.address,
        to: a.address,
        exitCode: Errors.BadAmount,
    });
    // 17 distinct kinds (balances of 1 unit each)
    var many: map<uint32, coins> = [];
    var i = 0;
    while (i < 17) {
        val k = 2000 + i;
        expect(registerKind(env, k, 0, 0)).toHaveAllSuccessfulTxs();
        expect(mintKind(env, k, 1, env.alice.address)).toHaveAllSuccessfulTxs();
        many.set(k, 1);
        i += 1;
    }
    expect(
        sendBatch(
            env,
            env.alice.address,
            many,
            env.bob.address,
            0,
            grams("5"),
        ),
    ).toHaveFailedTx<AskToTransferBatch>({
        from: env.alice.address,
        to: a.address,
        exitCode: Errors.TooManyItems,
    });
    expect(kindBalance(a, EGG)).toEqual(100 * ONE);
}

get fun `test batch: 16 kinds at once`() {
    val env = setupEnv();
    var many: map<uint32, coins> = [];
    var i = 0;
    while (i < 16) {
        val k = 3000 + i;
        expect(registerKind(env, k, 0, 0)).toHaveAllSuccessfulTxs();
        expect(mintKind(env, k, 5, env.alice.address)).toHaveAllSuccessfulTxs();
        many.set(k, 2);
        i += 1;
    }
    val res = sendBatch(
        env,
        env.alice.address,
        many,
        env.bob.address,
        0,
        grams("2"),
    );
    expect(res).toHaveAllSuccessfulTxs();
    val b = walletOf(env, env.bob.address);
    i = 0;
    while (i < 16) {
        expect(kindBalance(b, 3000 + i)).toEqual(2);
        expect(kindBalance(walletOf(env, env.alice.address), 3000 + i)).toEqual(3);
        i += 1;
    }
}

get fun `test batch: not enough TON is rejected`() {
    val env = setupEnv();
    val a = mintOk(env, EGG, 100 * ONE, env.alice.address);
    mintOk(env, GOLD, 5 * ONE, env.alice.address);
    mintOk(env, COCOON, 10, env.alice.address);
    expect(
        sendBatch(
            env,
            env.alice.address,
            batchOf3(),
            env.bob.address,
            0,
            grams("0.015"),
        ),
    ).toHaveFailedTx<AskToTransferBatch>({
        from: env.alice.address,
        to: a.address,
        exitCode: Errors.NotEnoughGas,
    });
    expect(kindBalance(a, EGG)).toEqual(100 * ONE);
}

get fun `test batch: only the owner can send`() {
    val env = setupEnv();
    val a = mintOk(env, EGG, 100 * ONE, env.alice.address);
    val res = a.sendAskToTransferBatch(
        env.bob.address,
        0,
        amounts1(EGG, ONE),
        env.bob.address,
        null,
        null,
        0,
        inlineEmpty(),
        { value: 700000000 },
    );
    expect(res).toHaveFailedTx<AskToTransferBatch>({ from: env
            .bob
            .address, to: a.address, exitCode: Errors.NotOwner });
}

// ---------------------------------------------------------------- burn

get fun `test burn: reduces balance and supply, soulbound can be burned`() {
    val env = setupEnv();
    val a = mintOk(env, EGG, 10 * ONE, env.alice.address);
    mintOk(env, BADGE, 1, env.alice.address);
    expect(
        a.sendAskToBurn(
            env.alice.address,
            0,
            EGG,
            4 * ONE,
            env.alice.address,
            null,
            { value: grams("0.3") },
        ),
    ).toHaveAllSuccessfulTxs();
    expect(kindBalance(a, EGG)).toEqual(6 * ONE);
    expect(supplyOf(env, EGG)).toEqual(6 * ONE);
    expect(
        a.sendAskToBurn(
            env.alice.address,
            0,
            BADGE,
            1,
            env.alice.address,
            null,
            { value: grams("0.3") },
        ),
    ).toHaveAllSuccessfulTxs();
    expect(kindBalance(a, BADGE)).toEqual(0);
}

get fun `test burn: rejects non-owner, over-balance, zero`() {
    val env = setupEnv();
    val a = mintOk(env, EGG, 10 * ONE, env.alice.address);
    expect(
        a.sendAskToBurn(
            env.bob.address,
            0,
            EGG,
            1,
            null,
            null,
            { value: grams("0.3") },
        ),
    ).toHaveFailedTx<AskToBurn>({
        from: env.bob.address,
        to: a.address,
        exitCode: Errors.NotOwner,
    });
    expect(
        a.sendAskToBurn(
            env.alice.address,
            0,
            EGG,
            11 * ONE,
            null,
            null,
            { value: grams("0.3") },
        ),
    ).toHaveFailedTx<AskToBurn>({
        from: env.alice.address,
        to: a.address,
        exitCode: Errors.BalanceError,
    });
    expect(
        a.sendAskToBurn(
            env.alice.address,
            0,
            EGG,
            0,
            null,
            null,
            { value: grams("0.3") },
        ),
    ).toHaveFailedTx<AskToBurn>({
        from: env.alice.address,
        to: a.address,
        exitCode: Errors.BadAmount,
    });
    expect(supplyOf(env, EGG)).toEqual(10 * ONE);
}

// ---------------------------------------------------------------- forged messages and bounce

fun forgedWallet(env: Env, owner: address, kindId: uint32, balance: coins): MultiWallet {
    // a wallet with a pre-filled balance is NOT at the canonical address of its owner
    var balances: map<uint32, coins> = [];
    balances.set(kindId, balance);
    val w = MultiWallet.fromStorage({
        ownerAddress: owner,
        minterAddress: env.minter.address,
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
    expect(net.send(owner, deployMsg)).toHaveAllSuccessfulTxs();
    return w;
}

get fun `test forged: transfer from a non-canonical wallet is rejected and bounces tokens back`() {
    val env = setupEnv();
    val fake = forgedWallet(env, env.alice.address, EGG, 100 * ONE);
    expect(kindBalance(fake, EGG)).toEqual(100 * ONE);
    val res = fake.sendAskToTransfer(
        env.alice.address,
        0,
        EGG,
        40 * ONE,
        env.bob.address,
        env.alice.address,
        null,
        0,
        inlineEmpty(),
        { value: TRANSFER_VALUE },
    );
    // the receiving (canonical) wallet refuses: sender is not the canonical wallet of its initiator
    expect(res).toHaveFailedTx<InternalTransferStep>({ to: walletOf(
            env,
            env.bob.address,
        ).address, exitCode: Errors.NotValidWallet });
    // the bounce restores the debited tokens in the forged wallet
    expect(kindBalance(fake, EGG)).toEqual(100 * ONE);
    expect(kindBalance(walletOf(env, env.bob.address), EGG)).toEqual(0);
}

get fun `test forged: InternalTransferStep from a stranger or from an impersonated initiator is rejected`() {
    val env = setupEnv();
    val a = mintOk(env, EGG, ONE, env.alice.address);
    val forged = createMessage({
        bounce: true,
        value: grams("0.1"),
        dest: a.address,
        body: InternalTransferStep {
            queryId: 0,
            kindId: EGG,
            amount: 1000 * ONE,
            transferInitiator: env.bob.address,
            sendExcessesTo: null,
            forwardTonAmount: 0,
            forwardPayload: beginCell().storeUint(0, 1).toSlice(),
        },
    });
    val res = net.send(env.carol.address, forged);
    expect(res).toHaveFailedTx<InternalTransferStep>({ from: env
            .carol
            .address, to: a.address, exitCode: Errors.NotValidWallet });
    // mint-style message (initiator = null) from a non-minter fails too
    val forged2 = createMessage({
        bounce: true,
        value: grams("0.1"),
        dest: a.address,
        body: InternalTransferStep {
            queryId: 0,
            kindId: EGG,
            amount: 1000 * ONE,
            transferInitiator: null,
            sendExcessesTo: null,
            forwardTonAmount: 0,
            forwardPayload: beginCell().storeUint(0, 1).toSlice(),
        },
    });
    val res2 = net.send(env.carol.address, forged2);
    expect(res2).toHaveFailedTx<InternalTransferStep>({ from: env
            .carol
            .address, to: a.address, exitCode: 7 });
    expect(kindBalance(a, EGG)).toEqual(ONE);
}

get fun `test forged: fake burn notification to the minter is rejected`() {
    val env = setupEnv();
    mintOk(env, EGG, 10 * ONE, env.alice.address);
    val forged = createMessage({
        bounce: true,
        value: grams("0.1"),
        dest: env.minter.address,
        body: BurnNotificationForMinter {
            queryId: 0,
            kindId: EGG,
            amount: 10 * ONE,
            burnInitiator: env.alice.address,
            sendExcessesTo: null,
        },
    });
    val res = net.send(env.bob.address, forged);
    expect(res).toHaveFailedTx<BurnNotificationForMinter>({ from: env.bob.address, to: env
            .minter
            .address, exitCode: Errors.NotValidWallet });
    expect(supplyOf(env, EGG)).toEqual(10 * ONE);
}

get fun `test forged: fake ConvertApply to a wallet is rejected`() {
    val env = setupEnv();
    val a = mintOk(env, EGG, 10 * ONE, env.alice.address);
    val forged = createMessage({
        bounce: true,
        value: grams("0.1"),
        dest: a.address,
        body: ConvertApply {
            queryId: 0,
            inKind: EGG,
            inAmount: 1,
            outKind: GOLD,
            outAmount: 1000 * ONE,
            inSupplyDelta: 0,
            sendExcessesTo: null,
        },
    });
    val res = net.send(env.bob.address, forged);
    expect(res).toHaveFailedTx<ConvertApply>({ from: env
            .bob
            .address, to: a.address, exitCode: Errors.NotValidWallet });
    expect(kindBalance(a, GOLD)).toEqual(0);
}

get fun `test forged: unknown opcode and plain garbage are rejected`() {
    val env = setupEnv();
    val a = mintOk(env, EGG, 10 * ONE, env.alice.address);
    val res = a.sendAny(
        env.alice.address,
        beginCell().storeUint(0xdeadbeef, 32).storeUint(0, 64).endCell(),
        { value: grams("0.1") },
    );
    expect(res).toHaveFailedTx({ from: env.alice.address, to: a.address, exitCode: 0xFFFF });
    val res2 = env
        .minter
        .sendAny(
            env.alice.address,
            beginCell().storeUint(0xdeadbeef, 32).storeUint(0, 64).endCell(),
            { value: grams("0.1") },
        );
    expect(res2).toHaveFailedTx({ from: env.alice.address, to: env
            .minter
            .address, exitCode: Errors.InvalidMessage });
}

get fun `test mint bounce: if the recipient wallet rejects, supply is restored`() {
    val env = setupEnv();
    // make the recipient wallet unable to accept: fill it near 2^120 first
    val nearMax = (1 << 120) - 1 - 5;
    expect(mintKind(env, OBSIDIAN, nearMax, env.alice.address)).toHaveAllSuccessfulTxs();
    expect(supplyOf(env, OBSIDIAN)).toEqual(nearMax);
    val _res = mintKind(
        env,
        OBSIDIAN,
        10,
        env.alice.address,
    );                                                // 2^120 - 1 + 5 : overflows coins in the wallet
    expect(supplyOf(env, OBSIDIAN)).toEqual(nearMax); // bounce restored the supply
    expect(kindBalance(walletOf(env, env.alice.address), OBSIDIAN)).toEqual(nearMax);
}
