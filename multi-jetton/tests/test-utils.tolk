import "@stdlib/exotic-cells"
import "@acton/build"
import "@acton/crypto"
import "@acton/emulation/network"
import "@acton/emulation/testing"
import "@acton/testing/expect"
import "@contracts/messages"
import "@contracts/storage"
import "@contracts/utils"
import "@wrappers/MultiMinter.gen"
import "@wrappers/MultiWallet.gen"

// kinds used in the tests (kind ids are arbitrary uint32; bit 31 = soulbound)
const EGG = 1
const GOLD = 2
const OBSIDIAN = 3
const COCOON = 4
const BADGE = 0x80000001

const FAR_FUTURE = 4000000000
const ONE = 1000000000 // 1.0 of a kind with 9 decimals
const ADMIN_VALUE = 500000000 // 0.5 TON attached to admin messages
const TRANSFER_VALUE = 300000000 // 0.3 TON for a user transfer
const FORWARD_TON = 50000000

struct Env {
    minter: MultiMinter
    admin: Treasury
    alice: Treasury
    bob: Treasury
    carol: Treasury
    cold: KeyPair // cold cert key (its public key is in every wallet address)
    hot: KeyPair  // hot signing key certified by `cold`
}

fun keyPairFromSeedNumber(n: int): KeyPair {
    return crypto.seedToKeyPair(n);
}

fun inlineEmpty(): PayloadInline | PayloadInRef {
    return PayloadInline { value: beginCell().storeUint(0, 1).toSlice() };
}

fun walletOf(env: Env, owner: address): MultiWallet {
    return MultiWallet.fromAddress(env.minter.getWalletAddress(owner));
}

fun kindBalance(w: MultiWallet, kindId: uint32): int {
    if (!testing.isDeployed(w.address)) {
        return 0;
    }
    return w.getKindBalance(kindId);
}

fun supplyOf(env: Env, kindId: uint32): int {
    return env.minter.getKind(kindId).totalSupply;
}

fun deployMinter(admin: Treasury, cold: KeyPair): MultiMinter {
    val minter = MultiMinter.fromStorage({
        adminAddress: admin.address,
        nextAdminAddress: null,
        certKey: cold.publicKey,
        metadata: beginCell().endCell(),
        kindsCount: 0,
        convertEnabled: false,
        kinds: [],
        recipes: [],
    });
    val res = minter.deploy(admin.address, { value: grams("5") });
    expect(res).toHaveSuccessfulDeploy({ to: minter.address });
    return minter;
}

fun registerKind(env: Env, kindId: uint32, maxSupply: coins, decimals: uint8): SendResultList {
    return env
        .minter
        .sendRegisterKind(
            env.admin.address,
            0,
            kindId,
            maxSupply,
            decimals,
            beginCell().storeUint(kindId, 32).endCell(),
            { value: ADMIN_VALUE },
        );
}

// four kinds like in the game: regular egg, golden, obsidian, cocoon + one soulbound badge
fun setupEnv(): Env {
    val admin = testing.treasury("admin");
    val cold = keyPairFromSeedNumber(1001);
    val hot = keyPairFromSeedNumber(2002);
    val minter = deployMinter(admin, cold);
    val env = Env {
        minter,
        admin,
        alice: testing.treasury("alice"),
        bob: testing.treasury("bob"),
        carol: testing.treasury("carol"),
        cold,
        hot,
    };
    expect(registerKind(env, EGG, 1000000000 * ONE, 9)).toHaveAllSuccessfulTxs();
    expect(registerKind(env, GOLD, 1000000 * ONE, 9)).toHaveAllSuccessfulTxs();
    expect(registerKind(env, OBSIDIAN, 0, 9)).toHaveAllSuccessfulTxs();
    expect(registerKind(env, COCOON, 1000, 0)).toHaveAllSuccessfulTxs();
    expect(registerKind(env, BADGE, 0, 0)).toHaveAllSuccessfulTxs();
    return env;
}

fun mintKind(env: Env, kindId: uint32, amount: coins, to: address): SendResultList {
    return env
        .minter
        .sendMintKind(
            env.admin.address,
            0,
            kindId,
            amount,
            to,
            grams("0.2"),
            0,
            { value: ADMIN_VALUE },
        );
}

fun mintOk(env: Env, kindId: uint32, amount: coins, to: address): MultiWallet {
    val res = mintKind(env, kindId, amount, to);
    expect(res).toHaveAllSuccessfulTxs();
    return walletOf(env, to);
}

fun transferKind(
    env: Env,
    from: address,
    kindId: uint32,
    amount: coins,
    to: address,
    customPayload: cell? = null,
    forwardTon: coins = 0,
    value: coins = TRANSFER_VALUE,
): SendResultList {
    return walletOf(env, from).sendAskToTransfer(
        from,
        0,
        kindId,
        amount,
        to,
        from,
        customPayload,
        forwardTon,
        inlineEmpty(),
        { value },
    );
}

// ---------------- claim helpers ----------------

fun fullProof(tree: map<address, AirdropLeaf>): cell {
    val root = tree.toLowLevelDict()!;
    return beginCell()
        .storeInt(3, 8)
        .storeUint(root.hash(), 256)
        .storeUint(root.depth(), 16)
        .storeRef(root)
        .endCellSpecial();
}

fun treeRoot(tree: map<address, AirdropLeaf>): uint256 {
    return tree.toLowLevelDict()!.hash();
}

fun leafOf(amounts: map<uint32, coins>): AirdropLeaf {
    return {
        startFrom: 0,
        expiredAt: FAR_FUTURE,
        amounts,
    };
}

fun amounts1(k1: uint32, v1: int): map<uint32, coins> {
    var m: map<uint32, coins> = [];
    m.set(k1, v1);
    return m;
}

fun amounts2(k1: uint32, v1: int, k2: uint32, v2: int): map<uint32, coins> {
    var m = amounts1(k1, v1);
    m.set(k2, v2);
    return m;
}

fun makeCert(env: Env, validUntil: uint32, minter: address): Cell<Cert> {
    val toSign = beginCell()
        .storeUint(env.hot.publicKey, 256)
        .storeUint(validUntil, 32)
        .storeAddress(minter)
        .endCell();
    return Cert {
        signerKey: env.hot.publicKey,
        validUntil,
        signature: crypto.sign(env.cold.privateKey, toSign) as bits512,
    }.toCell();
}

fun makeVoucherWith(
    _env: Env,
    hotPrivate: int,
    cert: Cell<Cert>,
    epoch: uint32,
    root: uint256,
    minter: address,
): Cell<Voucher> {
    val toSign = beginCell()
        .storeUint(epoch, 32)
        .storeUint(root, 256)
        .storeAddress(minter)
        .endCell();
    return Voucher {
        epoch,
        root,
        signature: crypto.sign(hotPrivate, toSign) as bits512,
        cert,
    }.toCell();
}

fun makeVoucher(env: Env, epoch: uint32, root: uint256): Cell<Voucher> {
    return makeVoucherWith(
        env,
        env.hot.privateKey,
        makeCert(env, FAR_FUTURE, env.minter.address),
        epoch,
        root,
        env.minter.address,
    );
}

fun claimPayload(voucher: Cell<Voucher>?, proof: cell): cell {
    return ClaimPayload { voucher, proof }.toCell() as cell;
}

fun claimGas(res: SendResultList, to: address): int {
    return res.getUsedGas({ to });
}

fun batchOf3(): map<uint32, coins> {
    var m = amounts2(EGG, 30 * ONE, GOLD, 2 * ONE);
    m.set(COCOON, 3);
    return m;
}

fun sendBatch(
    env: Env,
    from: address,
    items: map<uint32, coins>,
    to: address,
    forwardTon: coins = 0,
    value: coins = 700000000,
): SendResultList {
    return walletOf(env, from).sendAskToTransferBatch(
        from,
        0,
        items,
        to,
        from,
        null,
        forwardTon,
        inlineEmpty(),
        { value },
    );
}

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
