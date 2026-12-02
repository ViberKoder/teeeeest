import "@acton/emulation/network"
import "@acton/emulation/testing"
import "@acton/testing/expect"
import "test-utils"

get fun `test smoke: setup, mint, transfer`() {
    val env = setupEnv();
    val w = mintOk(env, EGG, 10 * ONE, env.alice.address);
    expect(kindBalance(w, EGG)).toEqual(10 * ONE);
    val res = transferKind(env, env.alice.address, EGG, 4 * ONE, env.bob.address);
    expect(res).toHaveAllSuccessfulTxs();
    expect(kindBalance(w, EGG)).toEqual(6 * ONE);
    expect(kindBalance(walletOf(env, env.bob.address), EGG)).toEqual(4 * ONE);
}
