// TVM dictionaries (HashmapE) and Merkle proofs of one key, in plain JS for the SFT claim tree.
// Labels follow the same rule as @ton/core (the shortest of short / long / same), so a dictionary built here has the same root hash
// as Dictionary.store in @ton/core; tests check both that and the proof against the compiled multi-jetton contract.
import { Builder, Cell } from './cell.js';

const lenBits = (n) => Math.ceil(Math.log2(n + 1));

function writeLabel(b, label, n) {
  const shortLen = 2 + 2 * label.length;
  const longLen = 2 + lenBits(n) + label.length;
  const same = label.length < 2 || label.every((x) => x === label[0]);
  const sameLen = 3 + lenBits(n);
  let kind = 'short', best = shortLen;
  if (longLen < best) { kind = 'long'; best = longLen; }
  if (same && sameLen < best) kind = 'same';
  if (kind === 'short') {
    b.bit(0);
    for (let i = 0; i < label.length; i++) b.bit(1);
    b.bit(0);
    for (const x of label) b.bit(x);
  } else if (kind === 'long') {
    b.bit(1).bit(0).uint(label.length, lenBits(n));
    for (const x of label) b.bit(x);
  } else {
    b.bit(1).bit(1).bit(label[0]).uint(label.length, lenBits(n));
  }
}

/**
 * Builds a dictionary.
 * @param {{ key: number[], write: (b: Builder) => void }[]} entries keys as bit arrays of length n (unique)
 * @returns {{ cell: Cell, node: object } | null} null for an empty dictionary; `node` is the tree used by proveKey
 */
export function buildDict(entries, n) {
  if (!entries.length) return null;
  const sorted = [...entries].sort((a, b) => cmpBits(a.key, b.key));
  const node = edge(sorted, 0, n);
  return { cell: node.cell, node };
}

function cmpBits(a, b) {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}

// entries are sorted and share the first `off` key bits; n bits remain
function edge(entries, off, n) {
  const first = entries[0].key, last = entries[entries.length - 1].key;
  let l = 0;
  while (l < n && first[off + l] === last[off + l]) l++; // sorted: the common prefix of all = the one of first and last
  const b = new Builder();
  writeLabel(b, first.slice(off, off + l), n);
  if (l === n) {
    if (entries.length !== 1) throw new Error('duplicate key');
    entries[0].write(b);
    return { cell: b.build(), at: off + l, children: null };
  }
  const split = entries.findIndex((e) => e.key[off + l] === 1);
  const left = edge(entries.slice(0, split), off + l + 1, n - l - 1);
  const right = edge(entries.slice(split), off + l + 1, n - l - 1);
  b.ref(left.cell).ref(right.cell);
  return { cell: b.build(), at: off + l, children: [left, right] };
}

/** A pruned branch standing for `c` (level 1). */
export async function pruned(c) {
  return new Builder().uint(1, 8).uint(1, 8).bytes(await c.hash()).uint(c.depth, 16).build(true);
}

/** The dictionary with every branch off the path to `key` pruned; the leaf itself (with its refs) is kept whole. */
async function prunedPath(node, key) {
  if (!node.children) return node.cell;
  const dir = key[node.at];
  const kids = [];
  for (let i = 0; i < 2; i++) kids.push(i === dir ? await prunedPath(node.children[i], key) : await pruned(node.children[i].cell));
  return new Cell(node.cell.bits.slice(), kids);
}

/** A MerkleProof exotic cell (type 3) proving `key` in the dictionary built by buildDict. */
export async function proveKey(dict, key) {
  const inner = await prunedPath(dict.node, key);
  return new Builder().uint(3, 8).bytes(await dict.cell.hash()).uint(dict.cell.depth, 16).ref(inner).build(true);
}

/** "0:<hex>" → the 267 key bits of an addr_std (tag 10, no anycast, workchain int8, 256-bit hash). */
export function addressKey(raw) {
  const b = new Builder().address(raw);
  return b.bits;
}

/** A uint key of n bits. */
export const uintKey = (v, n) => new Builder().uint(v, n).bits;
