// Egg Multi-Jetton (SFT): one wallet per owner, balances per "kind" inside the wallet.

// kind_id with bit 31 set is soulbound (cannot be transferred, only minted/claimed/burned)
const SOULBOUND_BIT = 0x80000000
// a claim touches every kind of the owner's leaf (~7.5k gas per kind, tx gas limit is 1M units; worst case measured in tests/claim.test.tolk)
const MAX_COINS = (1 << 120) - 1
const MAX_KINDS = 48
const MAX_BATCH_ITEMS = 16
const MAX_CONVERT_TIMES = 1000000

struct KindInfo {
    totalSupply: coins // issued by the minter (mint + convert); mintless claims are NOT counted
    maxSupply: coins   // 0 = unlimited; caps mint and convert, not mintless claims
    decimals: uint8    // display only; amounts are always integers of 10^-decimals
    meta: cell         // arbitrary properties (image, rarity, farming multiplier, ...)
}

struct Recipe {
    inKind: uint32
    inAmount: coins
    outKind: uint32
    outAmount: coins
    enabled: bool
}

struct MinterStorage {
    adminAddress: address?
    nextAdminAddress: address?
    // public key of the cold key that certifies hot signing keys; part of every wallet address
    certKey: uint256
    metadata: cell
    kindsCount: uint8
    convertEnabled: bool
    kinds: map<uint32, KindInfo>
    recipes: map<uint32, Recipe>
}

struct ClaimState {
    claimed: map<uint32, coins> // cumulative amount already credited per kind
    root: uint256               // cached merkle root (last verified voucher)
    epoch: uint32
    pendingId: uint64           // 0 = no claim reservation in flight; else the id (logical time) of the request
}

struct WalletStorage {
    ownerAddress: address
    minterAddress: address
    certKey: uint256
    balances: map<uint32, coins>
    claim: Cell<ClaimState>
}

fun MinterStorage.load(): MinterStorage {
    return MinterStorage.fromCell(contract.getData());
}

fun MinterStorage.save(self) {
    contract.setData(self.toCell());
}

fun WalletStorage.load(): WalletStorage {
    return WalletStorage.fromCell(contract.getData());
}

fun WalletStorage.save(self) {
    contract.setData(self.toCell());
}

fun emptyClaimState(): ClaimState {
    return {
        claimed: [],
        root: 0,
        epoch: 0,
        pendingId: 0,
    };
}

// get-method replies
struct WalletDataReply {
    ownerAddress: address
    minterAddress: address
    balances: map<uint32, coins>
    walletCode: cell
}

struct KindReply {
    found: bool
    totalSupply: coins
    maxSupply: coins
    decimals: uint8
    meta: cell?
}

struct RecipeReply {
    found: bool
    inKind: uint32
    inAmount: coins
    outKind: uint32
    outAmount: coins
    enabled: bool
}

struct ClaimStateReply {
    root: uint256
    epoch: uint32
    pendingId: uint64
}

struct MinterDataReply {
    adminAddress: address?
    certKey: uint256
    metadata: cell
    kindsCount: uint8
    convertEnabled: bool
    walletCode: cell
}
