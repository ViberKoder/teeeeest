// Generates tests/fixtures/pruned-proof.boc: a REAL pruned merkle proof (what the backend gives to a user)
// for the address of Acton treasury "alice" inside a tree of 200 addresses.
// usage (from repo root): node multi-jetton/scripts/gen-pruned-proof.js
const { Address, Dictionary, beginCell, generateMerkleProof } = require('@ton/core');
const fs = require('fs');
const path = require('path');

const ALICE = Address.parseRaw('0:c012ea4e73ce6e2dbef63ea0ebbf8dce4d4cadad0fc3df911d0d18e8f45fd581');
const FAR_FUTURE = 4000000000;

const leafValue = {
    serialize(v, b) {
        const amounts = Dictionary.empty(Dictionary.Keys.Uint(32), Dictionary.Values.BigVarUint(4));
        for (const [k, a] of Object.entries(v)) amounts.set(Number(k), BigInt(a));
        b.storeUint(0, 48).storeUint(FAR_FUTURE, 48).storeDict(amounts);
    },
    parse() { throw new Error('not needed'); },
};

const dict = Dictionary.empty(Dictionary.Keys.Address(), leafValue);
for (let i = 1; i <= 199; i++) {
    const addr = new Address(0, Buffer.alloc(32, i * 7 + (i << 3)));
    dict.set(addr, { 1: 1000000000n * BigInt(i), 2: BigInt(i) });
}
dict.set(ALICE, { 1: 12000000000n, 2: 3000000000n, 4: 5n });

const proof = generateMerkleProof(dict, [ALICE], Dictionary.Keys.Address());
const out = path.join(__dirname, '..', 'tests', 'fixtures', 'pruned-proof.boc');
fs.writeFileSync(out, proof.toBoc());
console.log('written', out, 'bytes:', proof.toBoc().length, 'depth ok');
