import "@acton/emulation/network"
import "@acton/emulation/testing"
import "@acton/testing/expect"
import "@contracts/errors"
import "@contracts/messages"
import "@contracts/storage"
import "@wrappers/MultiMinter.gen"
import "@wrappers/MultiWallet.gen"
import "test-utils"

fun setRecipe(
    env: Env,
    id: uint32,
    inKind: uint32,
    inAmount: coins,
    outKind: uint32,
    outAmount: coins,
    enabled: bool = true,
): SendResultList {
    return env
        .minter
        .sendSetRecipe(
            env.admin.address,
            0,
            id,
            inKind,
            inAmount,
            outKind,
            outAmount,
            enabled,
            { value: ADMIN_VALUE },
        );
}

fun enableConvert(env: Env, on: bool) {
    expect(
        env.minter.sendSetConvertEnabled(env.admin.address, 0, on, { value: ADMIN_VALUE }),
    ).toHaveAllSuccessfulTxs();
}

fun convert(
    env: Env,
    from: address,
    recipeId: uint32,
    times: uint32,
    value: coins = 400000000,
): SendResultList {
    return walletOf(env, from).sendAskToConvert(
        from,
        0,
        recipeId,
        times,
        from,
        null,
        { value },
    );
}

// ---------------------------------------------------------------- conversion is OFF by default

get fun `test convert: disabled by default - nothing changes and the TON comes back to the wallet`() {
    val env = setupEnv();
    expect(
        setRecipe(
            env,
            1,
            EGG,
            10 * ONE,
            GOLD,
            ONE,
        ),
    ).toHaveAllSuccessfulTxs();
    val a = mintOk(env, EGG, 100 * ONE, env.alice.address);
    val res = convert(env, env.alice.address, 1, 3);
    expect(res).toHaveFailedTx<ConvertRequest>({ to: env
            .minter
            .address, exitCode: Errors.ConvertDisabled });
    expect(kindBalance(a, EGG)).toEqual(100 * ONE);
    expect(kindBalance(a, GOLD)).toEqual(0);
    expect(supplyOf(env, EGG)).toEqual(100 * ONE);
    expect(supplyOf(env, GOLD)).toEqual(0);
}

get fun `test convert: the regular egg can NOT turn into gold while conversion is off (no recipe either)`() {
    val env = setupEnv();
    val a = mintOk(env, EGG, 100 * ONE, env.alice.address);
    val res = convert(env, env.alice.address, 1, 1);
    expect(res).toHaveFailedTx<ConvertRequest>({ to: env
            .minter
            .address, exitCode: Errors.ConvertDisabled });
    expect(kindBalance(a, GOLD)).toEqual(0);
}

// ---------------------------------------------------------------- conversion enabled later

get fun `test convert: after the admin enables it, 10 Egg become 1 Gold (times = 3)`() {
    val env = setupEnv();
    expect(
        setRecipe(
            env,
            1,
            EGG,
            10 * ONE,
            GOLD,
            ONE,
        ),
    ).toHaveAllSuccessfulTxs();
    enableConvert(env, true);
    expect(env.minter.getMinterData().convertEnabled).toBeTrue();
    expect(env.minter.getRecipe(1).found).toBeTrue();
    val a = mintOk(env, EGG, 100 * ONE, env.alice.address);
    val res = convert(env, env.alice.address, 1, 3);
    expect(res).toHaveAllSuccessfulTxs();
    expect(kindBalance(a, EGG)).toEqual(70 * ONE);
    expect(kindBalance(a, GOLD)).toEqual(3 * ONE);
    expect(supplyOf(env, EGG)).toEqual(70 * ONE);
    expect(supplyOf(env, GOLD)).toEqual(3 * ONE);
    // turning it off again stops it
    enableConvert(env, false);
    expect(convert(env, env.alice.address, 1, 1)).toHaveFailedTx<ConvertRequest>({ to: env
            .minter
            .address, exitCode: Errors.ConvertDisabled });
}

get fun `test convert: user without enough input - supply accounting is reverted, balances unchanged`() {
    val env = setupEnv();
    expect(
        setRecipe(
            env,
            1,
            EGG,
            10 * ONE,
            GOLD,
            ONE,
        ),
    ).toHaveAllSuccessfulTxs();
    enableConvert(env, true);
    val a = mintOk(env, EGG, 15 * ONE, env.alice.address);
    val res = convert(env, env.alice.address, 1, 3); // needs 30 EGG
    expect(res).toHaveSuccessfulTx<ConvertRevert>({ to: env.minter.address });
    expect(kindBalance(a, EGG)).toEqual(15 * ONE);
    expect(kindBalance(a, GOLD)).toEqual(0);
    expect(supplyOf(env, EGG)).toEqual(15 * ONE);
    expect(supplyOf(env, GOLD)).toEqual(0);
}

get fun `test convert: output cap, disabled recipe, unknown recipe, bad times`() {
    val env = setupEnv();
    enableConvert(env, true);
    expect(
        setRecipe(
            env,
            1,
            EGG,
            ONE,
            COCOON,
            600,
        ),
    ).toHaveAllSuccessfulTxs(); // COCOON cap is 1000
    expect(
        setRecipe(
            env,
            2,
            EGG,
            ONE,
            GOLD,
            ONE,
            false,
        ),
    ).toHaveAllSuccessfulTxs();
    val a = mintOk(env, EGG, 100 * ONE, env.alice.address);
    expect(convert(env, env.alice.address, 1, 1)).toHaveAllSuccessfulTxs();
    expect(kindBalance(a, COCOON)).toEqual(600);
    // 600 + 600 > 1000
    expect(convert(env, env.alice.address, 1, 1)).toHaveFailedTx<ConvertRequest>({ to: env
            .minter
            .address, exitCode: Errors.MaxSupplyExceeded });
    expect(convert(env, env.alice.address, 2, 1)).toHaveFailedTx<ConvertRequest>({ to: env
            .minter
            .address, exitCode: Errors.BadRecipe });
    expect(convert(env, env.alice.address, 99, 1)).toHaveFailedTx<ConvertRequest>({ to: env
            .minter
            .address, exitCode: Errors.BadRecipe });
    expect(convert(env, env.alice.address, 1, 0)).toHaveFailedTx<ConvertRequest>({ to: env
            .minter
            .address, exitCode: Errors.BadAmount });
    expect(convert(env, env.alice.address, 1, 1000001)).toHaveFailedTx<ConvertRequest>({ to: env
            .minter
            .address, exitCode: Errors.BadAmount });
    expect(kindBalance(a, EGG)).toEqual(99 * ONE);
    expect(supplyOf(env, COCOON)).toEqual(600);
}

get fun `test convert: recipe validation and admin only`() {
    val env = setupEnv();
    expect(
        setRecipe(
            env,
            1,
            EGG,
            ONE,
            EGG,
            ONE,
        ),
    ).toHaveFailedTx<SetRecipe>({ to: env.minter.address, exitCode: Errors.BadRecipe });
    expect(
        setRecipe(
            env,
            1,
            EGG,
            0,
            GOLD,
            ONE,
        ),
    ).toHaveFailedTx<SetRecipe>({ to: env.minter.address, exitCode: Errors.BadRecipe });
    expect(
        setRecipe(
            env,
            1,
            EGG,
            ONE,
            GOLD,
            0,
        ),
    ).toHaveFailedTx<SetRecipe>({ to: env.minter.address, exitCode: Errors.BadRecipe });
    expect(
        setRecipe(
            env,
            1,
            EGG,
            ONE,
            4242,
            ONE,
        ),
    ).toHaveFailedTx<SetRecipe>({ to: env.minter.address, exitCode: Errors.UnknownKind });
    val res = env
        .minter
        .sendSetRecipe(
            env.alice.address,
            0,
            1,
            EGG,
            ONE,
            GOLD,
            ONE,
            true,
            { value: ADMIN_VALUE },
        );
    expect(res).toHaveFailedTx<SetRecipe>({ to: env.minter.address, exitCode: Errors.NotOwner });
    val res2 = env.minter.sendSetConvertEnabled(env.alice.address, 0, true, { value: ADMIN_VALUE });
    expect(res2).toHaveFailedTx<SetConvertEnabled>({ to: env
            .minter
            .address, exitCode: Errors.NotOwner });
    expect(env.minter.getRecipe(1).found).toBeFalse();
    expect(env.minter.getMinterData().convertEnabled).toBeFalse();
}

get fun `test convert: converting tokens that were claimed (not in supply) counts in supply, nothing underflows`() {
    val env = setupEnv();
    expect(
        setRecipe(
            env,
            1,
            EGG,
            10 * ONE,
            GOLD,
            ONE,
        ),
    ).toHaveAllSuccessfulTxs();
    enableConvert(env, true);
    mintOk(env, EGG, 5 * ONE, env.alice.address);              // supply EGG = 5
    var tree: map<address, AirdropLeaf> = [];
    tree.set(env.alice.address, leafOf(amounts1(EGG, 100 * ONE)));
    val payload = claimPayload(makeVoucher(env, 1, treeRoot(tree)), fullProof(tree));
    val a = walletOf(env, env.alice.address);
    val res = a.sendAskToConvert(
        env.alice.address,
        0,
        1,
        5,
        env.alice.address,
        payload,
        { value: 800000000 },
    );
    expect(res).toHaveAllSuccessfulTxs();
    expect(kindBalance(a, EGG)).toEqual(105 * ONE - 50 * ONE); // 5 minted + 100 claimed - 50
    expect(kindBalance(a, GOLD)).toEqual(5 * ONE);
    expect(supplyOf(env, EGG)).toEqual(
        55 * ONE,
    );                                                         // 5 minted + 100 claimed - 50 (claims count in supply now)
    expect(supplyOf(env, GOLD)).toEqual(5 * ONE);
}

// wallet logic in isolation: the "minter" is a plain treasury, so the test can play its role
get fun `test convert apply: the wallet applies a valid request and reverts when inputs are gone`() {
    val env = setupEnv();
    val fakeMinter = testing.treasury("fake-minter");
    var balances: map<uint32, coins> = [];
    balances.set(EGG, 20 * ONE);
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
    // not enough inputs -> revert message goes back to the minter, nothing changes
    val res = w.sendConvertApply(
        fakeMinter.address,
        7,
        EGG,
        30 * ONE,
        GOLD,
        3 * ONE,
        4 * ONE,
        null,
        { value: grams("0.2") },
    );
    expect(res).toHaveSuccessfulTx<ConvertRevert>({ from: w.address, to: fakeMinter.address });
    expect(kindBalance(w, EGG)).toEqual(20 * ONE);
    expect(kindBalance(w, GOLD)).toEqual(0);
    // enough inputs -> applied
    val ok = w.sendConvertApply(
        fakeMinter.address,
        8,
        EGG,
        10 * ONE,
        GOLD,
        ONE,
        0,
        env.alice.address,
        { value: grams("0.2") },
    );
    expect(ok).toHaveAllSuccessfulTxs();
    expect(kindBalance(w, EGG)).toEqual(10 * ONE);
    expect(kindBalance(w, GOLD)).toEqual(ONE);
    // somebody else cannot apply
    val forged = w.sendConvertApply(
        env.bob.address,
        9,
        EGG,
        ONE,
        GOLD,
        1000 * ONE,
        0,
        null,
        { value: grams("0.2") },
    );
    expect(forged).toHaveFailedTx<ConvertApply>({ from: env
            .bob
            .address, to: w.address, exitCode: Errors.NotValidWallet });
}

// ---------------------------------------------------------------- admin

get fun `test admin: two-step admin change, wrong claimer, drop`() {
    val env = setupEnv();
    // alice proposes herself? only admin can propose
    expect(
        env
            .minter
            .sendChangeMinterAdmin(env.alice.address, 0, env.alice.address, { value: ADMIN_VALUE }),
    ).toHaveFailedTx<ChangeMinterAdmin>({
        to: env.minter.address,
        exitCode: Errors.NotOwner,
    });
    expect(
        env
            .minter
            .sendChangeMinterAdmin(env.admin.address, 0, env.bob.address, { value: ADMIN_VALUE }),
    ).toHaveAllSuccessfulTxs();
    expect(env.minter.getNextAdminAddress()).toEqual(env.bob.address);
    // admin still admin; carol cannot claim
    expect(
        env.minter.sendClaimMinterAdmin(env.carol.address, 0, { value: ADMIN_VALUE }),
    ).toHaveFailedTx<ClaimMinterAdmin>({
        to: env.minter.address,
        exitCode: Errors.NotOwner,
    });
    expect(
        env.minter.sendClaimMinterAdmin(env.bob.address, 0, { value: ADMIN_VALUE }),
    ).toHaveAllSuccessfulTxs();
    expect(env.minter.getMinterData().adminAddress).toEqual(env.bob.address);
    // old admin lost the rights
    expect(registerKind(env, 4321, 0, 9)).toHaveFailedTx<RegisterKind>({ to: env
            .minter
            .address, exitCode: Errors.NotOwner });
    // drop admin -> nobody can administrate anymore
    expect(
        env.minter.sendDropMinterAdmin(env.bob.address, 0, { value: ADMIN_VALUE }),
    ).toHaveAllSuccessfulTxs();
    expect(env.minter.getMinterData().adminAddress).toBeNull();
    expect(
        env
            .minter
            .sendRegisterKind(
                env.bob.address,
                0,
                4322,
                0,
                9,
                beginCell().endCell(),
                { value: ADMIN_VALUE },
            ),
    ).toHaveFailedTx<RegisterKind>({
        to: env.minter.address,
        exitCode: 7,
    });
    expect(mintKind(env, EGG, ONE, env.alice.address)).toHaveFailedTx<MintKind>({ to: env
            .minter
            .address, exitCode: 7 });
}

get fun `test admin: metadata and withdraw of excess TON`() {
    val env = setupEnv();
    val meta = beginCell().storeUint(77, 8).endCell();
    expect(
        env.minter.sendChangeMinterMetadata(env.admin.address, 0, meta, { value: ADMIN_VALUE }),
    ).toHaveAllSuccessfulTxs();
    expect(env.minter.getMinterData().metadata).toEqual(meta);
    expect(
        env.minter.sendChangeMinterMetadata(env.alice.address, 0, meta, { value: ADMIN_VALUE }),
    ).toHaveFailedTx<ChangeMinterMetadata>({
        to: env.minter.address,
        exitCode: Errors.NotOwner,
    });
    expect(
        env.minter.sendTopUpGrams(env.alice.address, { value: grams("5") }),
    ).toHaveAllSuccessfulTxs();
    val before = testing.getAccountBalance(env.minter.address);
    expect(
        env.minter.sendWithdrawExcess(env.alice.address, 0, grams("1"), { value: ADMIN_VALUE }),
    ).toHaveFailedTx<WithdrawExcess>({
        to: env.minter.address,
        exitCode: Errors.NotOwner,
    });
    expect(
        env
            .minter
            .sendWithdrawExcess(env.admin.address, 0, before + grams("1"), { value: ADMIN_VALUE }),
    ).toHaveFailedTx<WithdrawExcess>({
        to: env.minter.address,
        exitCode: Errors.NotEnoughGas,
    });
    val b2 = testing.getAccountBalance(env.minter.address);
    expect(
        env.minter.sendWithdrawExcess(env.admin.address, 0, grams("2"), { value: ADMIN_VALUE }),
    ).toHaveAllSuccessfulTxs();
    expect(testing.getAccountBalance(env.minter.address)).toBeLess(b2 - grams("1.4"));
}

get fun `test minter: accepts plain TON, TEP-89 wallet address discovery works`() {
    val env = setupEnv();
    expect(
        env.minter.sendTopUpGrams(env.alice.address, { value: grams("1") }),
    ).toHaveAllSuccessfulTxs();
    val plain = createMessage({ bounce: true, value: grams("1"), dest: env.minter.address });
    expect(net.send(env.alice.address, plain)).toHaveAllSuccessfulTxs();
    val res = env
        .minter
        .sendRequestWalletAddress(
            env.alice.address,
            5,
            env.bob.address,
            true,
            { value: grams("0.1") },
        );
    expect(res).toHaveAllSuccessfulTxs();
    expect(res).toHaveSuccessfulTx<ResponseWalletAddress>({ from: env.minter.address, to: env
            .alice
            .address });
    expect(env.minter.getWalletAddress(env.bob.address)).toEqual(
        walletOf(env, env.bob.address).address,
    );
}

get fun `test wallet addresses: one per owner, independent of kinds, different per owner and per minter`() {
    val env = setupEnv();
    val a1 = env.minter.getWalletAddress(env.alice.address);
    mintOk(env, EGG, ONE, env.alice.address);
    mintOk(env, GOLD, ONE, env.alice.address);
    expect(env.minter.getWalletAddress(env.alice.address)).toEqual(a1);
    expect(env.minter.getWalletAddress(env.bob.address)).toNotEqual(a1);
    val other = deployMinter(testing.treasury("other-admin"), env.cold);
    expect(other.getWalletAddress(env.alice.address)).toNotEqual(a1);
}
