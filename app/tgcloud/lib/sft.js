// The SFT (multi-jetton) claim: rare eggs a player earned in the game become their own on-chain balances, kind by kind.
//
// Nothing is sent to the blockchain by the bot. It keeps a dictionary  wallet address -> { startFrom, expiredAt, amounts by kind }
// (amounts are CUMULATIVE, straight from kind_ledger), signs its root with the hot key (a voucher), and hands the player a proof of
// their leaf. The player's own SFT wallet checks the voucher against the certificate the cold key signed (settings.multi_cert,
// set from the owner panel), checks the proof, and asks the minter to reserve the new amounts under each kind's maxSupply.
// See multi-jetton/contracts/claim.tolk and docs/EGG_KINDS.md.
//
// The plain EGG (kind 1) stays on its own jetton: the same ledger must never be claimable twice.
import { db } from 'sdk';
import { desc, eq, lt, sql } from 'sdk/db';
import { sftRoots, users } from '../schema.js';
import { fromHex, hex, sha256, toBase64 } from './bytes.js';
import { Builder, toBoc } from './cell.js';
import { publicKeyOf, sign } from './ed25519.js';
import { PUBLISHER_SEED } from './publisherkey.js';
import { addressKey, buildDict, proveKey, uintKey } from './sftdict.js';

export const SFT_KINDS = [2, 3, 4];
export const CLAIM_OP = 0xf51c6557;
const START_FROM = 0n;
const EXPIRED_AT = (1n << 48n) - 1n; // never: a signed amount stays claimable
// seconds: a root is reused this long without even reading the ledger (every open wallet asks; the tree is O(players) to build)
const REBUILD_EVERY = 30;

const settingOf = async (key) => (await db.get(sql`SELECT value AS v FROM settings WHERE key = ${key}`))?.v ?? '';

let botKeyMemo = null;
let checkedAt = 0; // the last time this isolate compared the ledger with the newest root

/** The SFT minter and the certificate, and whether the bot can sign vouchers that minter's wallets accept. */
export async function sftConfig(now) {
  const minter = await settingOf('multi_minter');
  const rawCert = await settingOf('multi_cert');
  const cert = rawCert ? JSON.parse(rawCert) : null;
  botKeyMemo ??= hex(await publicKeyOf(fromHex(PUBLISHER_SEED)));
  const botKey = botKeyMemo;
  let reason = null;
  if (!minter) reason = 'no-minter';
  else if (!cert) reason = 'no-cert';
  else if (cert.signerKey !== botKey) reason = 'cert-other-key';
  else if (Number(cert.validUntil) <= now) reason = 'cert-expired';
  return { minter: minter || null, cert, certKey: cert?.certKey ?? null, botKey, ready: !reason, reason };
}

/** Every verified wallet with what it earned of each rare kind (cumulative), sorted by address. */
async function sftLedger() {
  const rows = await db.all(sql`SELECT u.address AS address, k.kind AS kind, CAST(SUM(k.amount) AS TEXT) AS s FROM users u JOIN kind_ledger k ON k.tg_id = u.tg_id WHERE u.verified = 1 AND u.address IS NOT NULL AND k.kind IN (2, 3, 4) GROUP BY u.tg_id, k.kind`);
  const by = new Map();
  for (const r of rows) {
    if (BigInt(r.s) <= 0n) continue;
    if (!by.has(r.address)) by.set(r.address, {});
    by.get(r.address)[Number(r.kind)] = r.s;
  }
  return [...by.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([owner, amounts]) => ({ owner, amounts }));
}

const leafWriter = (amounts) => (b) => {
  const ks = Object.keys(amounts).map(Number).sort((x, y) => x - y);
  const inner = buildDict(ks.map((k) => ({ key: uintKey(k, 32), write: (v) => v.coins(BigInt(amounts[k])) })), 32);
  b.uint(START_FROM, 48).uint(EXPIRED_AT, 48);
  if (inner) b.bit(1).ref(inner.cell);
  else b.bit(0);
};

/** The claim tree of a leaf set: address (267 bits) -> AirdropLeaf. */
export function buildSftTree(leaves) {
  return buildDict(leaves.map((l) => ({ key: addressKey(l.owner), write: leafWriter(l.amounts) })), 267);
}

/** What the hot key signs: hash(epoch u32, root u256, minter) — as in claim.tolk. */
export const voucherHash = (epoch, root, minter) => new Builder().uint(epoch, 32).bytes(root).address(minter).build().hash();

/** The newest signed root, rebuilt when the ledger moved (at most every few seconds). Null until the owner set the minter and cert. */
export async function currentSftRoot(now) {
  const last = await db.select().from(sftRoots).orderBy(desc(sftRoots.epoch)).limit(1).get();
  const cfg = await sftConfig(now);
  if (!cfg.ready) return last && last.minter === cfg.minter ? last : null;
  if (last && last.minter === cfg.minter && now - Math.max(last.createdAt, checkedAt) < REBUILD_EVERY) return last;
  checkedAt = now;
  const leaves = await sftLedger();
  const leavesJson = JSON.stringify(leaves);
  const version = hex(await sha256(new TextEncoder().encode(`${cfg.minter}|${leavesJson}`)));
  if (last && last.version === version) return last;
  if (!leaves.length) return null;
  const tree = buildSftTree(leaves);
  const root = await tree.cell.hash();
  const epoch = (last?.epoch ?? 0) + 1;
  const signature = await sign(await voucherHash(epoch, root, cfg.minter), fromHex(PUBLISHER_SEED));
  const row = { epoch, version, minter: cfg.minter, root: hex(root), signature: hex(signature), leaves: leavesJson, createdAt: now };
  // two requests may build the same epoch at once: only the stored one is handed out
  const stored = await db.insert(sftRoots).values(row).onConflictDoNothing().returning().run();
  if (!stored.length) return db.select().from(sftRoots).where(eq(sftRoots.epoch, epoch)).get();
  memo = { key: `${epoch}:${row.root}`, tree, leaves };
  await db.update(sftRoots).set({ leaves: '' }).where(lt(sftRoots.epoch, epoch)).run();
  return row;
}

let memo = { key: '', tree: null, leaves: null };
function treeOf(row) {
  const key = `${row.epoch}:${row.root}`;
  if (memo.key !== key) {
    const leaves = JSON.parse(row.leaves);
    memo = { key, tree: buildSftTree(leaves), leaves };
  }
  return memo;
}

/** ClaimPayload { voucher: Cell<Voucher>?, proof: cell } with Voucher { epoch, root, signature, cert: Cell<Cert> }. */
async function claimPayloadCell(row, cert, proof) {
  const certCell = new Builder().bytes(fromHex(cert.signerKey)).uint(cert.validUntil, 32).bytes(fromHex(cert.signature)).build();
  const voucher = new Builder().uint(row.epoch, 32).bytes(fromHex(row.root)).bytes(fromHex(row.signature)).ref(certCell).build();
  return new Builder().uint(CLAIM_OP, 32).bit(1).ref(voucher).ref(proof).build();
}

/**
 * What the wallet needs to claim the rare kinds of `address`: the amounts in the newest root and the ready custom payload
 * (base64 BoC) for AskToTransfer / AskToTransferBatch / AskToBurn. Null when the address is in no root.
 */
export async function sftClaimFor(address, now) {
  const row = await currentSftRoot(now);
  if (!row || !row.leaves) return null;
  const { tree, leaves } = treeOf(row);
  const leaf = leaves.find((l) => l.owner === address);
  if (!leaf) return null;
  const cfg = await sftConfig(now);
  if (!cfg.cert) return null;
  const proof = await proveKey(tree, addressKey(address));
  const payload = await claimPayloadCell(row, cfg.cert, proof);
  return { minter: row.minter, epoch: row.epoch, root: row.root, amounts: leaf.amounts, payload: toBase64(await toBoc(payload)) };
}

/** Once a wallet was handed a proof it is the account's wallet for good (another one could claim the same ledger again). */
export async function lockWallet(tgId) {
  await db.update(users).set({ locked: 1 }).where(eq(users.tgId, tgId)).run();
}

/** Tests: forget what this isolate remembers between requests. */
export const resetSftCache = () => { checkedAt = 0; memo = { key: '', tree: null, leaves: null }; };
