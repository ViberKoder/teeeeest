import "@stdlib/exotic-cells"
import "errors"
import "messages"
import "storage"

// Verifies a merkle-proof exotic cell against `expectedRoot` and returns the proven dict root.
fun checkMerkleProof(proof: cell, expectedRoot: uint256): cell {
    var (s, isExotic) = proof.beginParseSpecial();
    assert (isExotic) throw Errors.BadProof;
    assert (s.loadUint(8) == 3) throw Errors.BadProof; // 3 = MerkleProof
    assert (s.loadUint(256) == expectedRoot) throw Errors.ProofRootMismatch;
    s.skipBits(16);                                    // depth
    return s.loadRef();
}

fun map<Uint32, coins>.balanceOf(self, kindId: Uint32): int {
    val r = self.get(kindId);
    return r.isFound ? r.loadValue() : 0;
}

fun map<Uint32, coins>.setBalance(mutate self, kindId: Uint32, value: int) {
    if (value == 0) {
        self.delete(kindId);
    } else {
        self.set(kindId, value);
    }
}

// Claim by "mintless" proof: credits (cumulative - already claimed) for every kind in the owner's leaf.
// Everything is reverted (the whole transaction fails) if anything is wrong.
// Returns the per-kind amounts still to be reserved (empty = nothing new).
fun prepareClaim(
    mutate st: ClaimState,
    payload: cell,
    ownerAddress: address,
    minterAddress: address,
    certKey: uint256,
): map<uint32, coins> {
    val cp = ClaimPayload.fromCell(payload, { throwIfOpcodeDoesNotMatch: Errors.InvalidOp });
    var root = st.root;
    var epoch = st.epoch;

    if (cp.voucher != null) {
        val v = cp.voucher.load();
        assert (v.epoch >= st.epoch) throw Errors.VoucherStaleEpoch;
        if (v.epoch == st.epoch) {
            // wallets replay the same signed voucher on later transfers: nothing new to verify,
            // but the root must be the one we already verified for this epoch
            assert (v.root == st.root) throw Errors.VoucherRootMismatch;
        } else {
            val cert = v.cert.load();
            assert (blockchain.now() <= cert.validUntil) throw Errors.CertExpired;
            val certHash = beginCell()
                .storeUint(cert.signerKey, 256)
                .storeUint(cert.validUntil, 32)
                .storeAddress(minterAddress)
                .endCell()
                .hash();
            assert (
                isSignatureValid(certHash, cert.signature as slice, certKey)
            ) throw Errors.CertBadSignature;
            val voucherHash = beginCell()
                .storeUint(v.epoch, 32)
                .storeUint(v.root, 256)
                .storeAddress(minterAddress)
                .endCell()
                .hash();
            assert (
                isSignatureValid(voucherHash, v.signature as slice, cert.signerKey)
            ) throw Errors.VoucherBadSignature;
            root = v.root;
            epoch = v.epoch;
        }
    }

    val treeRoot = checkMerkleProof(cp.proof, root);
    val tree = createMapFromLowLevelDict<address, AirdropLeaf>(treeRoot);
    val found = tree.get(ownerAddress);
    assert (found.isFound) throw Errors.LeafNotFound;
    val leaf = found.loadValue();
    assert (blockchain.now() >= leaf.startFrom) throw Errors.ClaimNotStarted;
    assert (blockchain.now() <= leaf.expiredAt) throw Errors.ClaimExpired;

    // nothing is credited here: only the not yet claimed part is computed. The minter must reserve it first
    // (it enforces maxSupply), then ClaimGrant credits it.
    var deltas: map<uint32, coins> = [];
    var entry = leaf.amounts.findFirst();
    while (entry.isFound) {
        val kindId = entry.getKey();
        val cumulative = entry.loadValue();
        val prev = st.claimed.balanceOf(kindId);
        // a leaf that shows LESS than already claimed is ignored for that kind (never blocks the user)
        if (cumulative > prev) {
            deltas.set(kindId, cumulative - prev);
        }
        entry = leaf.amounts.iterateNext(entry);
    }

    st.root = root;
    st.epoch = epoch;
    return deltas;
}
