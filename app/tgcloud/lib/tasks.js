// One-time tasks. Each pays once per player (the ledger ref is the task and the player) and is checked on the server — on the chain
// itself or in our own ledger — never on the client's word. Tasks that read our own data also need the player to have PLAYED (earned
// from hatching or eggs), so an empty account made for a task earns nothing.
import { db } from 'sdk';
import { eq, sql } from 'sdk/db';
import { users } from '../schema.js';
import { hasSentJetton, jettonBalanceOf } from './chain.js';
import { credit } from './ledger.js';
import { getSettings } from './settings.js';
import { customTaskList } from './customTasks.js';

const count = async (q) => Number((await db.get(q))?.n ?? 0);

/** id -> how it is checked. `chain` tasks need a verified wallet and ask the blockchain (slow, so they run last). */
export const TASKS = {
  claim: { chain: true, title: 'Claim your first EGG on-chain', hint: 'Move your eggs into your own wallet' },
  transfer: { chain: true, title: 'Send EGG to a friend', hint: 'Your first transfer to another wallet' },
  friend: { title: 'Bring your first friend', hint: 'Send an egg to someone new to Egg' },
  friends3: { title: 'Bring three friends', hint: 'Three players who joined through your eggs' },
  squad: { title: 'Join a squad', hint: 'Hatch together with a team' },
  premium: { title: 'Telegram Premium', hint: 'A one-time bonus for Premium accounts' },
  streak7: { title: 'Hatch on 7 different days', hint: 'Tap Hatch under the Egg post on seven days' },
  channel: { title: 'Egg for a channel', hint: 'Your first channel egg that brought a player' },
};

const done = async (tgId, task) => Boolean(await db.get(sql`SELECT 1 AS x FROM ledger WHERE ref = ${`task:${task}:${tgId}`}`));

async function qualifies(task, u) {
  const id = u.tgId;
  switch (task) {
    case 'friend': return (await count(sql`SELECT COUNT(*) AS n FROM pairs WHERE sender = ${id}`)) >= 1;
    case 'friends3': return (await count(sql`SELECT COUNT(*) AS n FROM pairs WHERE sender = ${id}`)) >= 3;
    case 'squad': return u.squad > 0;
    case 'premium': return u.premium === 1;
    case 'streak7': return (await count(sql`SELECT COUNT(*) AS n FROM ledger WHERE tg_id = ${id} AND kind = 'post'`)) >= 7;
    case 'channel': return (await count(sql`SELECT COUNT(*) AS n FROM ledger WHERE tg_id = ${id} AND kind = 'chsender'`)) >= 1;
    default: return false;
  }
}

/** True once the player earned something by playing (hatching, eggs, forwards): tasks never pay an account made only for them. */
export const hasPlayed = async (tgId) => (await count(sql`SELECT COUNT(*) AS n FROM ledger WHERE tg_id = ${tgId} AND kind IN ('post', 'inline', 'sender', 'chsender', 'forward')`)) > 0;

/** State of the tasks for a player; checks the ones not done yet and pays what is newly proven. */
export async function runTasks(tgId, now) {
  const S = await getSettings();
  const u = await db.select().from(users).where(eq(users.tgId, tgId)).get();
  const list = [];
  for (const id of Object.keys(TASKS)) list.push({ id, ...TASKS[id], done: await done(tgId, id), reward: S.tasks[id].toString() });
  const out = { list, claim: list[0].done, transfer: list[1].done, reward: { claim: S.tasks.claim.toString(), transfer: S.tasks.transfer.toString() } };
  // the owner's own tasks (link / channel / code, added in the panel): checked one by one when the player taps them
  out.custom = await customTaskList(tgId);
  if (!u || u.banned) return out;
  const played = await hasPlayed(tgId);
  const pay = async (t) => {
    if (t.done) return;
    if ((await credit({ tgId, amount: S.tasks[t.id], kind: 'task', ref: `task:${t.id}:${tgId}`, now })) !== 'banned') t.done = true;
  };
  // our own data first: cheap, and it works without a wallet
  for (const t of list) if (!t.chain && !t.done && played && (await qualifies(t.id, u))) await pay(t);
  // the chain: only for a verified wallet, and only while something is left to prove
  if (S.minter && u.verified && u.address && list.some((t) => t.chain && !t.done)) {
    try {
      const [c, tr] = list.filter((t) => t.chain);
      if (!c.done && (await jettonBalanceOf(u.address, S.minter)) > 0n) await pay(c);
      if (!tr.done && (await hasSentJetton(u.address, S.minter))) await pay(tr);
    } catch (e) {
      out.error = 'chain check failed, try again later';
    }
  }
  out.claim = list[0].done;
  out.transfer = list[1].done;
  return out;
}
