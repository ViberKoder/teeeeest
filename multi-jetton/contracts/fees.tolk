import "@stdlib/gas-payments"
import "errors"
import "sharding"

// Storage reserve: a wallet holds a dict of balances; budget for a generous upper bound.
const STORAGE_SIZE_MAX_WALLET_BITS = 6000
const STORAGE_SIZE_MAX_WALLET_CELLS = 24
const STORAGE_SIZE_INIT_STATE_WALLET_BITS = 1500
const STORAGE_SIZE_INIT_STATE_WALLET_CELLS = 4
const MIN_STORAGE_DURATION = 5 * 365 * 24 * 3600 // 5 years

// Gas budgets (units), checked against real measurements in tests/gas.test.tolk.
// Claim gas is NOT a constant: it is measured at run time with getGasConsumedAtTheMoment().
const GAS_WALLET_SEND_REST = 22000 // transfer/convert/burn work after the claim part
const GAS_WALLET_RECEIVE = 22000 // credit on the receiving wallet (incl. dict update + notification)
const GAS_BURN_NOTIFICATION = 20000 // minter side of burn
const GAS_CLAIM_MINTER_BASE = 25000 // minter side of a claim reservation
const GAS_CLAIM_MINTER_PER_KIND = 12500
const GAS_CLAIM_GRANT_BASE = 20000 // wallet side of ClaimGrant
const GAS_CLAIM_GRANT_PER_KIND = 8500
const GAS_CLAIM_RESUME_VERIFY = 15000 // the re-executed message skips the claim and only pays dispatch
const GAS_MINTER_CONVERT = 30000 // minter side of convert (request + apply handling on wallet)

fun calculateWalletMinStorageFee(): coins {
    return calculateStorageFee(
        MY_WORKCHAIN,
        MIN_STORAGE_DURATION,
        STORAGE_SIZE_MAX_WALLET_BITS,
        STORAGE_SIZE_MAX_WALLET_CELLS,
    );
}

fun forwardInitStateOverhead(): coins {
    return calculateForwardFeeWithoutLumpPrice(
        MY_WORKCHAIN,
        STORAGE_SIZE_INIT_STATE_WALLET_BITS,
        STORAGE_SIZE_INIT_STATE_WALLET_CELLS,
    );
}

// items = number of internal transfers that will be sent (1 for a plain transfer)
fun calcMinimalTransferAmount(
    forwardTonAmount: int,
    fwdFee: int,
    items: int,
    gasConsumedSoFar: int,
): int {
    val messagesCount = items + (forwardTonAmount != 0 ? 1 : 0);
    return forwardTonAmount +
        // each message is paid twice: once as the forward fee of our outgoing message, once more
        // as the fee the receiving side will pay for its own follow-ups (excesses / notification)
        2 * messagesCount * fwdFee +
        forwardInitStateOverhead() +
        calculateGasFee(MY_WORKCHAIN, gasConsumedSoFar + GAS_WALLET_SEND_REST) +
        items * calculateGasFee(MY_WORKCHAIN, GAS_WALLET_RECEIVE) +
        calculateWalletMinStorageFee();
}

fun checkAmountIsEnoughToTransfer(
    msgValue: int,
    forwardTonAmount: int,
    fwdFee: int,
    items: int,
    gasConsumedSoFar: int,
) {
    val minAmount = calcMinimalTransferAmount(forwardTonAmount, fwdFee, items, gasConsumedSoFar);
    assert (msgValue > minAmount) throw Errors.NotEnoughGas;
}

fun checkAmountIsEnoughToBurn(msgValue: int, fwdFee: int, gasConsumedSoFar: int) {
    val minAmount = 2 * fwdFee +
        calculateGasFee(MY_WORKCHAIN, gasConsumedSoFar + GAS_WALLET_SEND_REST) +
        calculateGasFee(MY_WORKCHAIN, GAS_BURN_NOTIFICATION);
    assert (msgValue > minAmount) throw Errors.NotEnoughGas;
}

fun checkAmountIsEnoughToConvert(msgValue: int, fwdFee: int, gasConsumedSoFar: int) {
    val minAmount = 4 * fwdFee +
        calculateGasFee(MY_WORKCHAIN, gasConsumedSoFar + GAS_WALLET_SEND_REST) +
        calculateGasFee(MY_WORKCHAIN, GAS_MINTER_CONVERT) +
        calculateWalletMinStorageFee();
    assert (msgValue > minAmount) throw Errors.NotEnoughGas;
}

// extra TON the claim round trip (wallet -> minter -> wallet -> wallet) needs on top of a plain operation
fun calcClaimRoundTripCost(fwdFee: int, kindsCount: int, gasConsumedSoFar: int): int {
    return 6 * fwdFee +
        calculateGasFee(
            MY_WORKCHAIN,
            gasConsumedSoFar + GAS_CLAIM_MINTER_BASE + GAS_CLAIM_GRANT_BASE +
                GAS_CLAIM_RESUME_VERIFY +
                kindsCount * (GAS_CLAIM_MINTER_PER_KIND + GAS_CLAIM_GRANT_PER_KIND),
        );
}
