import "sharding"
import "storage"

fun calcDeployedWallet(
    ownerAddress: address,
    minterAddress: address,
    certKey: uint256,
    walletCode: cell,
): AutoDeployAddress {
    val emptyStorage: WalletStorage = {
        ownerAddress,
        minterAddress,
        certKey,
        balances: [],
        claim: emptyClaimState().toCell(),
    };
    return {
        workchain: MY_WORKCHAIN,
        stateInit: { code: walletCode, data: emptyStorage.toCell() },
        toShard: { fixedPrefixLength: SHARD_DEPTH, closeTo: ownerAddress },
    };
}

fun calcWalletAddress(
    ownerAddress: address,
    minterAddress: address,
    certKey: uint256,
    walletCode: cell,
): address {
    return calcDeployedWallet(ownerAddress, minterAddress, certKey, walletCode).calculateAddress();
}
