import "@stdlib/gas-payments"
import "@gen/MultiWallet.code"
import "errors"
import "fees"
import "messages"
import "sharding"
import "storage"
import "utils"

contract MultiMinter {
    author: "Egg"
    version: "0.1.0"
    description: "Egg Multi-Jetton minter (SFT): kind registry, supply caps, recipes (disabled by default)"
    storage: MinterStorage
    incomingMessages: AllowedMessageToMinter
}

type AllowedMessageToMinter =
    | MintKind
    | BurnNotificationForMinter
    | ConvertRequest
    | ConvertRevert
    | ClaimReserve
    | RequestWalletAddress
    | RegisterKind
    | SetRecipe
    | SetConvertEnabled
    | ChangeMinterAdmin
    | ClaimMinterAdmin
    | DropMinterAdmin
    | ChangeMinterMetadata
    | WithdrawExcess
    | TopUpGrams

fun assertSenderIsAdmin(senderAddress: address, adminAddress: address?) {
    // a dropped admin is null: the comparison fails with TVM error 7, no admin operation is possible
    assert (senderAddress == adminAddress!) throw Errors.NotOwner;
}

// supply arithmetic never throws below zero: the minter must not get stuck
fun subClamped(a: int, b: int): int {
    return a > b ? a - b : 0;
}

// adds delta (can be negative) to totalSupply of a kind if it exists; returns actually applied delta
fun MinterStorage.addSupply(mutate self, kindId: uint32, delta: int): int {
    val r = self.kinds.get(kindId);
    if (!r.isFound) {
        return 0;
    }
    var info = r.loadValue();
    val oldSupply: int = info.totalSupply;
    val newSupply: int = delta >= 0 ? oldSupply + delta : subClamped(oldSupply, -delta);
    val applied: int = newSupply - oldSupply;
    info.totalSupply = newSupply;
    self.kinds.set(kindId, info);
    return applied;
}

fun onBouncedMessage(in: InMessageBounced) {
    in.bouncedBody.skipBouncedPrefix();
    // only a failed mint is restored; other bounces are ignored (an exception is fine)
    val msg = lazy InternalTransferStep.fromSlice(in.bouncedBody);
    var storage = MinterStorage.load();
    storage.addSupply(msg.kindId, -msg.amount);
    storage.save();
}

fun onInternalMessage(in: InMessage) {
    val msg = lazy AllowedMessageToMinter.fromSlice(in.body);

    match (msg) {
        MintKind => {
            var storage = MinterStorage.load();
            assertSenderIsAdmin(in.senderAddress, storage.adminAddress);
            assert (msg.mintRecipient.getWorkchain() == MY_WORKCHAIN) throw Errors.WrongWorkchain;
            assert (msg.amount > 0) throw Errors.BadAmount;
            val kind = storage.kinds.get(msg.kindId);
            assert (kind.isFound) throw Errors.UnknownKind;
            var info = kind.loadValue();
            val newSupply = info.totalSupply + msg.amount;
            assert (
                info.maxSupply == 0 || newSupply <= info.maxSupply
            ) throw Errors.MaxSupplyExceeded;
            // a little more than needed is fine: it is sent by the admin and excesses return to them
            checkAmountIsEnoughToTransfer(
                msg.tonAmount,
                msg.forwardTonAmount,
                in.originalForwardFee,
                1,
                getGasConsumedAtTheMoment(),
            );
            info.totalSupply = newSupply;
            storage.kinds.set(msg.kindId, info);
            storage.save();

            reserveGramsOnBalance(grams("0.01"), RESERVE_MODE_EXACT_AMOUNT);
            val deployMsg = createMessage({
                bounce: BounceMode.Only256BitsOfBody,
                dest: calcDeployedWallet(
                    msg.mintRecipient,
                    contract.getAddress(),
                    storage.certKey,
                    multiWalletCompiledCode(),
                ),
                value: msg.tonAmount,
                body: InternalTransferStep {
                    queryId: msg.queryId,
                    kindId: msg.kindId,
                    amount: msg.amount,
                    transferInitiator: null,
                    sendExcessesTo: storage.adminAddress,
                    forwardTonAmount: msg.forwardTonAmount,
                    forwardPayload: beginCell().storeUint(0, 1).toSlice(),
                },
            });
            deployMsg.send(SEND_MODE_PAY_FEES_SEPARATELY | SEND_MODE_BOUNCE_ON_ACTION_FAIL);
        }

        ClaimReserve => {
            var storage = MinterStorage.load();
            assert (
                in.senderAddress ==
                calcWalletAddress(
                    msg.owner,
                    contract.getAddress(),
                    storage.certKey,
                    multiWalletCompiledCode(),
                )
            ) throw Errors.NotValidWallet;
            // per kind: the whole delta or nothing. maxSupply is checked against EVERYTHING in circulation
            // (minted + claimed + converted - burned), so the cap holds for claims too.
            var granted: map<uint32, coins> = [];
            var it = msg.deltas.findFirst();
            while (it.isFound) {
                val kindId = it.getKey();
                val delta = it.loadValue();
                val kind = storage.kinds.get(kindId);
                if (kind.isFound) {
                    val info = kind.loadValue();
                    if (
                        info.totalSupply + delta <= MAX_COINS &&
                        (info.maxSupply == 0 || info.totalSupply + delta <= info.maxSupply)
                    ) {
                        storage.addSupply(kindId, delta);
                        granted.set(kindId, delta);
                    }
                }
                it = msg.deltas.iterateNext(it);
            }
            storage.save();
            val grantMsg = createMessage({
                bounce: BounceMode.NoBounce,
                dest: in.senderAddress,
                value: 0,
                body: ClaimGrant {
                    queryId: msg.queryId,
                    granted,
                    resume: msg.resume,
                },
            });
            grantMsg.send(SEND_MODE_CARRY_ALL_REMAINING_MESSAGE_VALUE);
        }

        BurnNotificationForMinter => {
            var storage = MinterStorage.load();
            assert (
                in.senderAddress ==
                calcWalletAddress(
                    msg.burnInitiator,
                    contract.getAddress(),
                    storage.certKey,
                    multiWalletCompiledCode(),
                )
            ) throw Errors.NotValidWallet;
            storage.addSupply(msg.kindId, -msg.amount);
            storage.save();

            if (msg.sendExcessesTo == null) {
                return;
            }
            val excessesMsg = createMessage({
                bounce: BounceMode.NoBounce,
                dest: msg.sendExcessesTo,
                value: 0,
                body: ReturnExcessesBack { queryId: msg.queryId },
            });
            excessesMsg.send(SEND_MODE_IGNORE_ERRORS | SEND_MODE_CARRY_ALL_REMAINING_MESSAGE_VALUE);
        }

        ConvertRequest => {
            var storage = MinterStorage.load();
            assert (
                in.senderAddress ==
                calcWalletAddress(
                    msg.owner,
                    contract.getAddress(),
                    storage.certKey,
                    multiWalletCompiledCode(),
                )
            ) throw Errors.NotValidWallet;
            assert (storage.convertEnabled) throw Errors.ConvertDisabled;
            assert (msg.times > 0 && msg.times <= MAX_CONVERT_TIMES) throw Errors.BadAmount;
            val rr = storage.recipes.get(msg.recipeId);
            assert (rr.isFound) throw Errors.BadRecipe;
            val recipe = rr.loadValue();
            assert (recipe.enabled) throw Errors.BadRecipe;
            val inAmount = recipe.inAmount * msg.times;
            val outAmount = recipe.outAmount * msg.times;

            // reserve the cap of the output kind first, then burn the input from supply
            val outKind = storage.kinds.get(recipe.outKind);
            assert (outKind.isFound) throw Errors.UnknownKind;
            val outInfo = outKind.loadValue();
            assert (
                outInfo.maxSupply == 0 || outInfo.totalSupply + outAmount <= outInfo.maxSupply
            ) throw Errors.MaxSupplyExceeded;
            val inSupplyDelta = -storage.addSupply(recipe.inKind, -inAmount);
            storage.addSupply(recipe.outKind, outAmount);
            storage.save();

            val applyMsg = createMessage({
                bounce: BounceMode.NoBounce,
                dest: in.senderAddress,
                value: 0,
                body: ConvertApply {
                    queryId: msg.queryId,
                    inKind: recipe.inKind,
                    inAmount,
                    outKind: recipe.outKind,
                    outAmount,
                    inSupplyDelta,
                    sendExcessesTo: msg.sendExcessesTo,
                },
            });
            applyMsg.send(SEND_MODE_CARRY_ALL_REMAINING_MESSAGE_VALUE);
        }

        ConvertRevert => {
            var storage = MinterStorage.load();
            assert (
                in.senderAddress ==
                calcWalletAddress(
                    msg.owner,
                    contract.getAddress(),
                    storage.certKey,
                    multiWalletCompiledCode(),
                )
            ) throw Errors.NotValidWallet;
            storage.addSupply(msg.outKind, -msg.outAmount);
            storage.addSupply(msg.inKind, msg.inSupplyDelta);
            storage.save();
        }

        RequestWalletAddress => {
            val storage = MinterStorage.load();
            val ownerAddress: Cell<address>? = msg.includeOwnerAddress
                ? msg.ownerAddress.toCell()
                : null;
            var walletAddress: address? = null;
            if (msg.ownerAddress.getWorkchain() == MY_WORKCHAIN) {
                walletAddress = calcWalletAddress(
                    msg.ownerAddress,
                    contract.getAddress(),
                    storage.certKey,
                    multiWalletCompiledCode(),
                );
            }
            val respondMsg = createMessage({
                bounce: BounceMode.NoBounce,
                dest: in.senderAddress,
                value: 0,
                body: ResponseWalletAddress {
                    queryId: msg.queryId,
                    walletAddress,
                    ownerAddress,
                },
            });
            respondMsg.send(
                SEND_MODE_CARRY_ALL_REMAINING_MESSAGE_VALUE | SEND_MODE_BOUNCE_ON_ACTION_FAIL,
            );
        }

        RegisterKind => {
            var storage = MinterStorage.load();
            assertSenderIsAdmin(in.senderAddress, storage.adminAddress);
            assert (!storage.kinds.exists(msg.kindId)) throw Errors.KindExists;
            assert (storage.kindsCount < MAX_KINDS) throw Errors.TooManyKinds;
            assert (msg.decimals <= 18) throw Errors.BadDecimals;
            storage
                .kinds
                .set(
                    msg.kindId,
                    {
                        totalSupply: 0,
                        maxSupply: msg.maxSupply,
                        decimals: msg.decimals,
                        meta: msg.meta,
                    },
                );
            storage.kindsCount += 1;
            storage.save();
        }

        SetRecipe => {
            var storage = MinterStorage.load();
            assertSenderIsAdmin(in.senderAddress, storage.adminAddress);
            assert (
                msg.inKind != msg.outKind && msg.inAmount > 0 && msg.outAmount > 0
            ) throw Errors.BadRecipe;
            assert (
                storage.kinds.exists(msg.inKind) && storage.kinds.exists(msg.outKind)
            ) throw Errors.UnknownKind;
            storage
                .recipes
                .set(
                    msg.recipeId,
                    {
                        inKind: msg.inKind,
                        inAmount: msg.inAmount,
                        outKind: msg.outKind,
                        outAmount: msg.outAmount,
                        enabled: msg.enabled,
                    },
                );
            storage.save();
        }

        SetConvertEnabled => {
            var storage = MinterStorage.load();
            assertSenderIsAdmin(in.senderAddress, storage.adminAddress);
            storage.convertEnabled = msg.enabled;
            storage.save();
        }

        ChangeMinterAdmin => {
            var storage = MinterStorage.load();
            assertSenderIsAdmin(in.senderAddress, storage.adminAddress);
            storage.nextAdminAddress = msg.newAdminAddress;
            storage.save();
        }

        ClaimMinterAdmin => {
            var storage = MinterStorage.load();
            assertSenderIsAdmin(in.senderAddress, storage.nextAdminAddress);
            storage.adminAddress = storage.nextAdminAddress;
            storage.nextAdminAddress = null;
            storage.save();
        }

        DropMinterAdmin => {
            var storage = MinterStorage.load();
            assertSenderIsAdmin(in.senderAddress, storage.adminAddress);
            storage.adminAddress = null;
            storage.nextAdminAddress = null;
            storage.save();
        }

        ChangeMinterMetadata => {
            var storage = MinterStorage.load();
            assertSenderIsAdmin(in.senderAddress, storage.adminAddress);
            storage.metadata = msg.newMetadata;
            storage.save();
        }

        WithdrawExcess => {
            val storage = MinterStorage.load();
            assertSenderIsAdmin(in.senderAddress, storage.adminAddress);
            // always keep 0.1 TON on the minter
            assert (
                contract.getOriginalBalance() >= msg.amount + grams("0.1")
            ) throw Errors.NotEnoughGas;
            val withdrawMsg = createMessage({
                bounce: BounceMode.NoBounce,
                dest: in.senderAddress,
                value: msg.amount,
            });
            withdrawMsg.send(SEND_MODE_PAY_FEES_SEPARATELY);
        }

        TopUpGrams => {
            // just accept grams
        }

        else => {
            // a plain TON top-up has an empty body; anything else is an error
            assert (in.body.isEmpty()) throw Errors.InvalidMessage;
        }
    }
}

get fun get_minter_data(): MinterDataReply {
    val storage = MinterStorage.load();
    return {
        adminAddress: storage.adminAddress,
        certKey: storage.certKey,
        metadata: storage.metadata,
        kindsCount: storage.kindsCount,
        convertEnabled: storage.convertEnabled,
        walletCode: multiWalletCompiledCode(),
    };
}

get fun get_kind(kindId: uint32): KindReply {
    val storage = MinterStorage.load();
    val r = storage.kinds.get(kindId);
    if (!r.isFound) {
        return {
            found: false,
            totalSupply: 0,
            maxSupply: 0,
            decimals: 0,
            meta: null,
        };
    }
    val info = r.loadValue();
    return {
        found: true,
        totalSupply: info.totalSupply,
        maxSupply: info.maxSupply,
        decimals: info.decimals,
        meta: info.meta,
    };
}

get fun get_recipe(recipeId: uint32): RecipeReply {
    val storage = MinterStorage.load();
    val r = storage.recipes.get(recipeId);
    if (!r.isFound) {
        return {
            found: false,
            inKind: 0,
            inAmount: 0,
            outKind: 0,
            outAmount: 0,
            enabled: false,
        };
    }
    val x = r.loadValue();
    return {
        found: true,
        inKind: x.inKind,
        inAmount: x.inAmount,
        outKind: x.outKind,
        outAmount: x.outAmount,
        enabled: x.enabled,
    };
}

get fun get_wallet_address(ownerAddress: address): address {
    val storage = MinterStorage.load();
    return calcWalletAddress(
        ownerAddress,
        contract.getAddress(),
        storage.certKey,
        multiWalletCompiledCode(),
    );
}

get fun get_next_admin_address(): address? {
    return MinterStorage.load().nextAdminAddress;
}
