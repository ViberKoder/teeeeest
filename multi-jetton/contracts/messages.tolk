type ForwardPayloadRemainder = RemainingBitsAndRefs

struct (0b0) PayloadInline {
    value: RemainingBitsAndRefs
}

struct (0b1) PayloadInRef {
    value: Cell<RemainingBitsAndRefs>
}

// ---- user -> wallet ----

// transfer ONE kind
struct (0x8beb946e) AskToTransfer {
    queryId: uint64
    kindId: uint32
    amount: coins
    transferRecipient: address
    sendExcessesTo: address?
    customPayload: cell? // optional ClaimPayload: claim happens inside this same transfer
    forwardTonAmount: coins
    @abi.clientType(PayloadInline | PayloadInRef)
    forwardPayload: ForwardPayloadRemainder
}

// transfer up to MAX_BATCH_ITEMS kinds to one recipient (fan-out: one internal transfer per kind)
struct (0x885563ea) AskToTransferBatch {
    queryId: uint64
    items: map<uint32, coins>
    transferRecipient: address
    sendExcessesTo: address?
    customPayload: cell?
    forwardTonAmount: coins
    @abi.clientType(PayloadInline | PayloadInRef)
    forwardPayload: ForwardPayloadRemainder
}

struct (0x036ae470) AskToBurn {
    queryId: uint64
    kindId: uint32
    amount: coins
    sendExcessesTo: address?
    customPayload: cell?
}

// turn kind A into kind B by a recipe (disabled until the admin enables conversion)
struct (0x0c3f87cf) AskToConvert {
    queryId: uint64
    recipeId: uint32
    times: uint32
    sendExcessesTo: address?
    customPayload: cell?
}

// ---- wallet -> wallet ----

// field order matters: queryId, kindId, amount must come first (they are restored from a bounce)
struct (0x0a5cb0d9) InternalTransferStep {
    queryId: uint64
    kindId: uint32
    amount: coins
    transferInitiator: address? // null when minting
    sendExcessesTo: address?
    forwardTonAmount: coins
    @abi.clientType(PayloadInline | PayloadInRef)
    forwardPayload: ForwardPayloadRemainder
}

struct (0x6432adfb) TransferNotificationForRecipient {
    queryId: uint64
    kindId: uint32
    amount: coins
    transferInitiator: address?
    @abi.clientType(PayloadInline | PayloadInRef)
    forwardPayload: ForwardPayloadRemainder
}

struct (0xd53276db) ReturnExcessesBack {
    queryId: uint64
}

// ---- wallet <-> minter ----

struct (0x4d2425cf) BurnNotificationForMinter {
    queryId: uint64
    kindId: uint32
    amount: coins
    burnInitiator: address
    sendExcessesTo: address?
}

struct (0x9134b77c) ConvertRequest {
    queryId: uint64
    recipeId: uint32
    times: uint32
    owner: address
    sendExcessesTo: address?
}

struct (0x753db1f3) ConvertApply {
    queryId: uint64
    inKind: uint32
    inAmount: coins
    outKind: uint32
    outAmount: coins
    inSupplyDelta: coins // how much the minter actually subtracted from supply[inKind]
    sendExcessesTo: address?
}

struct (0x45a711e0) ConvertRevert {
    queryId: uint64
    inKind: uint32
    inAmount: coins
    outKind: uint32
    outAmount: coins
    inSupplyDelta: coins
    owner: address
}

// ---- TEP-89 ----

struct (0x2c76b973) RequestWalletAddress {
    queryId: uint64
    ownerAddress: address
    includeOwnerAddress: bool
}

struct (0xd1735400) ResponseWalletAddress {
    queryId: uint64
    walletAddress: address?
    ownerAddress: Cell<address>?
}

// ---- admin -> minter ----

struct (0xe393311e) RegisterKind {
    queryId: uint64
    kindId: uint32
    maxSupply: coins
    decimals: uint8
    meta: cell
}

struct (0xf6f47b11) SetRecipe {
    queryId: uint64
    recipeId: uint32
    inKind: uint32
    inAmount: coins
    outKind: uint32
    outAmount: coins
    enabled: bool
}

struct (0x1c0de001) SetConvertEnabled {
    queryId: uint64
    enabled: bool
}

struct (0x55200a15) MintKind {
    queryId: uint64
    kindId: uint32
    amount: coins
    mintRecipient: address
    tonAmount: coins
    forwardTonAmount: coins
}

struct (0x6501f354) ChangeMinterAdmin {
    queryId: uint64
    newAdminAddress: address
}

struct (0xfb88e119) ClaimMinterAdmin {
    queryId: uint64
}

struct (0x7431f221) DropMinterAdmin {
    queryId: uint64
}

struct (0xcb862902) ChangeMinterMetadata {
    queryId: uint64
    newMetadata: cell
}

struct (0x1c0de002) WithdrawExcess {
    queryId: uint64
    amount: coins
}

struct (0xd372158c) TopUpGrams {}

// ---- mintless claim (custom payload of a transfer / batch / convert) ----

// cert: the cold key (certKey in the wallet address) authorises a hot signing key until `validUntil`
struct Cert {
    signerKey: uint256
    validUntil: uint32
    signature: bits512
}

// signed by the hot key: hash(epoch, root, minter)
struct Voucher {
    epoch: uint32
    root: uint256
    signature: bits512
    cert: Cell<Cert>
}

struct (0xf51c6557) ClaimPayload {
    voucher: Cell<Voucher>?
    proof: cell
}

// wallet -> minter: reserve (count into totalSupply, respecting maxSupply) newly claimable amounts.
// `resume` is the original user message (transfer/burn/convert) that the wallet re-executes after the grant.
struct (0x5c1a1001) ClaimReserve {
    queryId: uint64
    owner: address
    deltas: map<uint32, coins>
    resume: cell
}

// minter -> wallet: per kind either the whole requested delta or nothing (cap reached / kind unknown)
struct (0x5c1a1002) ClaimGrant {
    queryId: uint64
    granted: map<uint32, coins>
    resume: cell
}

// tree leaf, key = owner address (267 bits); amounts are CUMULATIVE per kind
struct AirdropLeaf {
    startFrom: uint48
    expiredAt: uint48
    amounts: map<uint32, coins>
}

// "forward payload" is TL/B `(Either Cell ^Cell)`: if a ref, no other data must exist
fun ForwardPayloadRemainder.checkIsCorrectTlbEither(self) {
    var mutableCopy = self;
    if (mutableCopy.loadMaybeRef() != null) {
        mutableCopy.assertEnd();
    }
}
