// Small one-time tasks. Each pays once per player (the ledger ref is the task and the player) and is verified on the chain
// itself, never on the client's word:
//   claim     — the player's wallet holds EGG on-chain, i.e. they made their first claim;
//   transfer  — the wallet sent EGG to another address.
import { db } from 'sdk';
import { eq, sql } from 'sdk/db';
import { users } from '../schema.js';
import { hasSentJetton, jettonBalanceOf } from './chain.js';
import { credit } from './ledger.js';
import { getSettings } from './settings.js';

const done = async (tgId, task) => Boolean(await db.get(sql`SELECT 1 AS x FROM ledger WHERE ref = ${`task:${task}:${tgId}`}`));

/** State of the tasks for a player; checks the chain for the ones not done yet and pays what is newly proven. */
export async function runTasks(tgId, now) {
  const S = await getSettings();
  const u = await db.select().from(users).where(eq(users.tgId, tgId)).get();
  const out = { claim: await done(tgId, 'claim'), transfer: await done(tgId, 'transfer'), reward: { claim: S.reward.taskClaim.toString(), transfer: S.reward.taskTransfer.toString() } };
  if (!u?.verified || !u.address || (out.claim && out.transfer)) return out;
  try {
    if (!out.claim && (await jettonBalanceOf(u.address, S.minter)) > 0n) {
      out.claim = (await credit({ tgId, amount: S.reward.taskClaim, kind: 'task', ref: `task:claim:${tgId}`, now })) !== 'banned';
    }
    if (!out.transfer && (await hasSentJetton(u.address, S.minter))) {
      out.transfer = (await credit({ tgId, amount: S.reward.taskTransfer, kind: 'task', ref: `task:transfer:${tgId}`, now })) !== 'banned';
    }
  } catch (e) {
    out.error = 'chain check failed, try again later';
  }
  return out;
}
