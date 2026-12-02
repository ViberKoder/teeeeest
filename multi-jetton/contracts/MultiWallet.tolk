import "@stdlib/gas-payments"
import "claim"
import "errors"
import "fees"
import "messages"
import "sharding"
import "storage"
import "utils"

contract MultiWallet {
    author: "Egg"
    version: "0.1.0"
    description: "Egg Multi-Jetton wallet (SFT): balances of many kinds per owner, mintless claim inside transfers"
    storage: WalletStorage
    incomingMessages: AllowedMessageToWallet
}

type AllowedMessageToWallet =
    | AskToTransfer
    | AskToTransferBatch
    | AskToBurn
    | AskToConvert
    | InternalTransferStep
    | ConvertApply
    | TopUpGrams

type BounceOpToHandle = InternalTransferStep | BurnNotificationForMinter | ConvertRequest

// When a message we sent bounced, give the tokens back (queryId, kindId, amount come first in both).
fun onBouncedMessage(in: InMessageBounced) {
    in.bouncedBody.skipBouncedPrefix();
    val msg = lazy BounceOpToHandle.fromSlice(in.bouncedBody);
    match (msg) {
        InternalTransferStep => {
            restoreBalance(msg.kindId, msg.amount);
        }
        BurnNotificationForMinter => {
            restoreBalance(msg.kindId, msg.amount);
        }
        ConvertRequest => {
            // nothing was debited when the request was sent: the returned TON just stays on the wallet
        }
    }
}

fun restoreBalance(kindId: uint32, amount: coins) {
    var storage = WalletStorage.load();
    storage.balances.setBalance(kindId, storage.balances.balanceOf(kindId) + amount);
    storage.save();
}

// Leaves on balance everything the contract had before this message (plus storage debt),
// so only the TON that came with the message is spent/returned.
fun reserveBeforeMessageValue(valueCoins: coins) {
    val toLeaveOnBalance = contract.getOriginalBalance() - valueCoins +
        contract.getStorageDuePayment();
    reserveGramsOnBalance(
        max(toLeaveOnBalance, calculateWalletMinStorageFee()),
        RESERVE_MODE_AT_MOST,
    );
}

// Runs the optional claim payload against the in-memory storage; returns count of credited kinds.
fun WalletStorage.claimIfAny(mutate self, payload: cell?): int {
    if (payload == null) {
        return 0;
    }
    var st = self.claim.load();
    val credited = applyClaim(
        mutate self.balances,
        mutate st,
        payload,
        self.ownerAddress,
        self.minterAddress,
        self.certKey,
    );
    self.claim = st.toCell();
    return credited;
}

fun emptyPayload(): ForwardPayloadRemainder {
    return beginCell().storeUint(0, 1).toSlice();
}

fun onInternalMessage(in: InMessage) {
    val msg = lazy AllowedMessageToWallet.fromSlice(in.body);

    match (msg) {
        InternalTransferStep => {
            var storage = WalletStorage.load();
            if (in.senderAddress != storage.minterAddress) {
                assert (
                    in.senderAddress ==
                    calcWalletAddress(
                        msg.transferInitiator!,
                        storage.minterAddress,
                        storage.certKey,
                        contract.getCode(),
                    )
                ) throw Errors.NotValidWallet;
            }
            storage
                .balances
                .setBalance(
                    msg.kindId,
                    storage.balances.balanceOf(msg.kindId) + msg.amount,
                );
            storage.save();

            if (msg.forwardTonAmount != 0) {
                val notifyOwnerMsg = createMessage({
                    bounce: BounceMode.NoBounce,
                    dest: storage.ownerAddress,
                    value: msg.forwardTonAmount,
                    body: TransferNotificationForRecipient {
                        queryId: msg.queryId,
                        kindId: msg.kindId,
                        amount: msg.amount,
                        transferInitiator: msg.transferInitiator,
                        forwardPayload: msg.forwardPayload,
                    },
                });
                notifyOwnerMsg.send(
                    SEND_MODE_PAY_FEES_SEPARATELY | SEND_MODE_BOUNCE_ON_ACTION_FAIL,
                );
            }

            if (msg.sendExcessesTo != null) {
                reserveBeforeMessageValue(in.valueCoins);
                val excessesMsg = createMessage({
                    bounce: BounceMode.NoBounce,
                    dest: msg.sendExcessesTo,
                    value: 0,
                    body: ReturnExcessesBack { queryId: msg.queryId },
                });
                // SAFETY: the storage reserve was taken before (reserveBeforeMessageValue); only the remaining incoming TON is returned.
                excessesMsg.send(SEND_MODE_CARRY_ALL_BALANCE | SEND_MODE_IGNORE_ERRORS);
            }
        }

        AskToTransfer => {
            msg.forwardPayload.checkIsCorrectTlbEither();
            assert (
                msg.transferRecipient.getWorkchain() == MY_WORKCHAIN
            ) throw Errors.WrongWorkchain;
            assert ((msg.kindId & SOULBOUND_BIT) == 0) throw Errors.Soulbound;
            assert (msg.amount > 0) throw Errors.BadAmount;

            var storage = WalletStorage.load();
            assert (in.senderAddress == storage.ownerAddress) throw Errors.NotOwner;
            storage.claimIfAny(msg.customPayload);
            checkAmountIsEnoughToTransfer(
                in.valueCoins,
                msg.forwardTonAmount,
                in.originalForwardFee,
                1,
                getGasConsumedAtTheMoment(),
            );

            val balance = storage.balances.balanceOf(msg.kindId);
            assert (balance >= msg.amount) throw Errors.BalanceError;
            storage.balances.setBalance(msg.kindId, balance - msg.amount);
            storage.save();

            val deployMsg = createMessage({
                bounce: BounceMode.Only256BitsOfBody,
                dest: calcDeployedWallet(
                    msg.transferRecipient,
                    storage.minterAddress,
                    storage.certKey,
                    contract.getCode(),
                ),
                value: 0,
                body: InternalTransferStep {
                    queryId: msg.queryId,
                    kindId: msg.kindId,
                    amount: msg.amount,
                    transferInitiator: storage.ownerAddress,
                    sendExcessesTo: msg.sendExcessesTo,
                    forwardTonAmount: msg.forwardTonAmount,
                    forwardPayload: msg.forwardPayload,
                },
            });
            deployMsg.send(
                SEND_MODE_CARRY_ALL_REMAINING_MESSAGE_VALUE | SEND_MODE_BOUNCE_ON_ACTION_FAIL,
            );
        }

        AskToTransferBatch => {
            msg.forwardPayload.checkIsCorrectTlbEither();
            assert (
                msg.transferRecipient.getWorkchain() == MY_WORKCHAIN
            ) throw Errors.WrongWorkchain;
            assert (!msg.items.isEmpty()) throw Errors.BadAmount;

            var storage = WalletStorage.load();
            assert (in.senderAddress == storage.ownerAddress) throw Errors.NotOwner;
            storage.claimIfAny(msg.customPayload);

            // 1) validate + debit everything, count items
            var count = 0;
            var it = msg.items.findFirst();
            while (it.isFound) {
                val kindId = it.getKey();
                val amount = it.loadValue();
                assert ((kindId & SOULBOUND_BIT) == 0) throw Errors.Soulbound;
                assert (amount > 0) throw Errors.BadAmount;
                val balance = storage.balances.balanceOf(kindId);
                assert (balance >= amount) throw Errors.BalanceError;
                storage.balances.setBalance(kindId, balance - amount);
                count += 1;
                assert (count <= MAX_BATCH_ITEMS) throw Errors.TooManyItems;
                it = msg.items.iterateNext(it);
            }
            checkAmountIsEnoughToTransfer(
                in.valueCoins,
                msg.forwardTonAmount,
                in.originalForwardFee,
                count,
                getGasConsumedAtTheMoment(),
            );
            storage.save();

            // 2) fan out one internal transfer per kind; the LAST one carries notification/excesses
            reserveBeforeMessageValue(in.valueCoins);
            val recipientDeploy = calcDeployedWallet(
                msg.transferRecipient,
                storage.minterAddress,
                storage.certKey,
                contract.getCode(),
            );
            val recipientAddress = recipientDeploy.calculateAddress();
            // the first message deploys the recipient wallet (needs StateInit fee + storage),
            // the others only pay for forward fee + gas
            val nextMessageValue = in.originalForwardFee +
                calculateGasFee(MY_WORKCHAIN, GAS_WALLET_RECEIVE);
            val firstMessageValue = nextMessageValue + forwardInitStateOverhead() +
                calculateWalletMinStorageFee();
            var index = 0;
            it = msg.items.findFirst();
            while (it.isFound) {
                index += 1;
                val isLast = index == count;
                val step = InternalTransferStep {
                    queryId: msg.queryId,
                    kindId: it.getKey(),
                    amount: it.loadValue(),
                    transferInitiator: storage.ownerAddress,
                    sendExcessesTo: isLast ? msg.sendExcessesTo : null,
                    forwardTonAmount: isLast ? msg.forwardTonAmount : 0,
                    forwardPayload: isLast ? msg.forwardPayload : emptyPayload(),
                };
                // only the first message carries the StateInit (messages between two wallets are ordered)
                val dest: AutoDeployAddress | address = index == 1
                    ? recipientDeploy
                    : recipientAddress;
                val outMsg = createMessage({
                    bounce: BounceMode.Only256BitsOfBody,
                    dest,
                    value: index == 1 ? firstMessageValue : nextMessageValue,
                    body: step,
                });
                outMsg.send(
                    isLast
                        ? SEND_MODE_CARRY_ALL_BALANCE | SEND_MODE_BOUNCE_ON_ACTION_FAIL
                        : SEND_MODE_PAY_FEES_SEPARATELY | SEND_MODE_BOUNCE_ON_ACTION_FAIL,
                );
                it = msg.items.iterateNext(it);
            }
        }

        AskToBurn => {
            var storage = WalletStorage.load();
            assert (in.senderAddress == storage.ownerAddress) throw Errors.NotOwner;
            assert (msg.amount > 0) throw Errors.BadAmount;
            storage.claimIfAny(msg.customPayload);
            checkAmountIsEnoughToBurn(
                in.valueCoins,
                in.originalForwardFee,
                getGasConsumedAtTheMoment(),
            );
            val balance = storage.balances.balanceOf(msg.kindId);
            assert (balance >= msg.amount) throw Errors.BalanceError;
            storage.balances.setBalance(msg.kindId, balance - msg.amount);
            storage.save();

            val notifyMinterMsg = createMessage({
                bounce: BounceMode.Only256BitsOfBody,
                dest: storage.minterAddress,
                value: 0,
                body: BurnNotificationForMinter {
                    queryId: msg.queryId,
                    kindId: msg.kindId,
                    amount: msg.amount,
                    burnInitiator: storage.ownerAddress,
                    sendExcessesTo: msg.sendExcessesTo,
                },
            });
            notifyMinterMsg.send(
                SEND_MODE_CARRY_ALL_REMAINING_MESSAGE_VALUE | SEND_MODE_BOUNCE_ON_ACTION_FAIL,
            );
        }

        AskToConvert => {
            var storage = WalletStorage.load();
            assert (in.senderAddress == storage.ownerAddress) throw Errors.NotOwner;
            storage.claimIfAny(msg.customPayload);
            checkAmountIsEnoughToConvert(
                in.valueCoins,
                in.originalForwardFee,
                getGasConsumedAtTheMoment(),
            );
            storage.save(); // nothing is debited yet; the minter decides, then sends ConvertApply

            val requestMsg = createMessage({
                bounce: BounceMode.Only256BitsOfBody,
                dest: storage.minterAddress,
                value: 0,
                body: ConvertRequest {
                    queryId: msg.queryId,
                    recipeId: msg.recipeId,
                    times: msg.times,
                    owner: storage.ownerAddress,
                    sendExcessesTo: msg.sendExcessesTo,
                },
            });
            requestMsg.send(
                SEND_MODE_CARRY_ALL_REMAINING_MESSAGE_VALUE | SEND_MODE_BOUNCE_ON_ACTION_FAIL,
            );
        }

        ConvertApply => {
            var storage = WalletStorage.load();
            assert (in.senderAddress == storage.minterAddress) throw Errors.NotValidWallet;
            val inBalance = storage.balances.balanceOf(msg.inKind);
            if (inBalance < msg.inAmount) {
                // the user spent the inputs after sending the request: ask the minter to undo its accounting
                val revertMsg = createMessage({
                    bounce: BounceMode.NoBounce,
                    dest: storage.minterAddress,
                    value: 0,
                    body: ConvertRevert {
                        queryId: msg.queryId,
                        inKind: msg.inKind,
                        inAmount: msg.inAmount,
                        outKind: msg.outKind,
                        outAmount: msg.outAmount,
                        inSupplyDelta: msg.inSupplyDelta,
                        owner: storage.ownerAddress,
                    },
                });
                revertMsg.send(SEND_MODE_CARRY_ALL_REMAINING_MESSAGE_VALUE);
                return;
            }
            storage.balances.setBalance(msg.inKind, inBalance - msg.inAmount);
            storage
                .balances
                .setBalance(
                    msg.outKind,
                    storage.balances.balanceOf(msg.outKind) + msg.outAmount,
                );
            storage.save();

            if (msg.sendExcessesTo != null) {
                reserveBeforeMessageValue(in.valueCoins);
                val excessesMsg = createMessage({
                    bounce: BounceMode.NoBounce,
                    dest: msg.sendExcessesTo,
                    value: 0,
                    body: ReturnExcessesBack { queryId: msg.queryId },
                });
                // SAFETY: the storage reserve was taken before (reserveBeforeMessageValue); only the remaining incoming TON is returned.
                excessesMsg.send(SEND_MODE_CARRY_ALL_BALANCE | SEND_MODE_IGNORE_ERRORS);
            }
        }

        TopUpGrams => {
            // just accept grams
        }

        else => throw 0xFFFF,
    }
}

get fun get_wallet_data(): WalletDataReply {
    val storage = WalletStorage.load();
    return {
        ownerAddress: storage.ownerAddress,
        minterAddress: storage.minterAddress,
        balances: storage.balances,
        walletCode: contract.getCode(),
    };
}

get fun get_kind_balance(kindId: uint32): int {
    val storage = WalletStorage.load();
    return storage.balances.balanceOf(kindId);
}

get fun get_claimed(kindId: uint32): int {
    val st = WalletStorage.load().claim.load();
    return st.claimed.balanceOf(kindId);
}

get fun get_claim_state(): ClaimStateReply {
    val st = WalletStorage.load().claim.load();
    return { root: st.root, epoch: st.epoch };
}
