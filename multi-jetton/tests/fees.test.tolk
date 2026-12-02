import "@acton/emulation/network"
import "@acton/emulation/testing"
import "@acton/testing/expect"
import "@wrappers/MultiMinter.gen"
import "@wrappers/MultiWallet.gen"
import "test-utils"

// Idea: for every attached TON value there are only two allowed outcomes:
//  (a) the wallet refuses at once: nothing moved,
//  (b) everything succeeds: tokens arrived and no transaction failed.
// "Half done" (debited but not delivered, or action phase failure) must never happen.

fun transferOutcomeOk(env: Env, value: coins, forwardTon: coins): bool {
    val aBefore = kindBalance(walletOf(env, env.alice.address), EGG);
    val bBefore = env.bobEgg();
    val res = transferKind(
        env,
        env.alice.address,
        EGG,
        ONE,
        env.bob.address,
        null,
        forwardTon,
        value,
    );
    val aAfter = kindBalance(walletOf(env, env.alice.address), EGG);
    val bAfter = env.bobEgg();
    if (bAfter == bBefore + ONE) {
        expect(res).toHaveAllSuccessfulTxs();
        expect(aAfter).toEqual(aBefore - ONE);
        return true;
    }
    expect(aAfter).toEqual(aBefore);
    expect(bAfter).toEqual(bBefore);
    return false;
}

fun Env.bobEgg(self): int {
    return kindBalance(walletOf(self, self.bob.address), EGG);
}

get fun `test fees: single transfer has no half-done state for any attached value`() {
    val env = setupEnv();
    mintOk(env, EGG, 1000 * ONE, env.alice.address);
    var v = 20000000;
    var accepted = 0;
    while (v <= 120000000) {
        if (transferOutcomeOk(env, v, 0)) {
            accepted += 1;
        }
        v += 5000000;
    }
    expect(accepted).toBeGreater(0);
    v = 40000000;
    accepted = 0;
    while (v <= 160000000) {
        if (transferOutcomeOk(env, v, FORWARD_TON)) {
            accepted += 1;
        }
        v += 5000000;
    }
    expect(accepted).toBeGreater(0);
    expect(transferOutcomeOk(env, TRANSFER_VALUE, FORWARD_TON)).toBeTrue();
}

fun batchOutcomeOk(env: Env, value: coins, forwardTon: coins): bool {
    val aGold = kindBalance(walletOf(env, env.alice.address), GOLD);
    val bGold = kindBalance(walletOf(env, env.bob.address), GOLD);
    val res = sendBatch(
        env,
        env.alice.address,
        batchOf3(),
        env.bob.address,
        forwardTon,
        value,
    );
    val aw = walletOf(env, env.alice.address);
    val bGold2 = kindBalance(walletOf(env, env.bob.address), GOLD);
    if (bGold2 == bGold + 2 * ONE) {
        expect(res).toHaveAllSuccessfulTxs();
        expect(kindBalance(aw, GOLD)).toEqual(aGold - 2 * ONE);
        return true;
    }
    expect(kindBalance(aw, GOLD)).toEqual(aGold);
    expect(bGold2).toEqual(bGold);
    return false;
}

get fun `test fees: batch of 3 has no half-done state for any attached value`() {
    val env = setupEnv();
    mintOk(env, EGG, 1000 * ONE, env.alice.address);
    mintOk(env, GOLD, 500 * ONE, env.alice.address);
    mintOk(env, COCOON, 500, env.alice.address);
    var v = 30000000;
    var accepted = 0;
    while (v <= 200000000) {
        if (batchOutcomeOk(env, v, 0)) {
            accepted += 1;
        }
        if (batchOutcomeOk(env, v + 50000000, FORWARD_TON)) {
            accepted += 1;
        }
        v += 10000000;
    }
    expect(accepted).toBeGreater(0);
}

get fun `test fees: gas of the real handlers stays under the constants in fees`() {
    val env = setupEnv();
    mintOk(env, EGG, 100 * ONE, env.alice.address);
    mintOk(env, GOLD, 5 * ONE, env.alice.address);
    val res = transferKind(
        env,
        env.alice.address,
        EGG,
        10 * ONE,
        env.bob.address,
        null,
        FORWARD_TON,
    );
    expect(res).toHaveAllSuccessfulTxs();
    val sendGas = res.getUsedGas({ to: walletOf(env, env.alice.address).address });
    expect(sendGas).toBeLess(40000);
    // receiving wallet (deploys with StateInit): to bob's wallet
    val recvGas = res.getUsedGas({ to: walletOf(env, env.bob.address).address });
    expect(recvGas).toBeLess(40000);
    // burn
    val burn = walletOf(env, env.alice.address).sendAskToBurn(
        env.alice.address,
        0,
        EGG,
        ONE,
        env.alice.address,
        null,
        { value: TRANSFER_VALUE },
    );
    expect(burn).toHaveAllSuccessfulTxs();
    expect(burn.getUsedGas({ to: env.minter.address })).toBeLess(40000);
}
