// "Send egg" to a friend in a chat (inline mode). The final rules (see lib/rules.js):
//  - the friend must be NEW to Egg, or this is the one reply egg of a pair that already paid the other way;
//  - a (sender, recipient) pair earns only once, ever (unique row in `pairs`);
//  - Premium pays 3 instead of 1 on the Premium side; never more.
// An egg that pays nothing for this tapper is NOT used up: it stays hatchable by someone it does pay.
import { api, db } from 'sdk';
import { and, eq, lt, sql } from 'sdk/db';
import { eggs, pairs, users } from '../schema.js';
import { BOT_USERNAME } from './config.js';
import { credit, fmtEgg } from './ledger.js';
import { mac } from './mac.js';
import { friendReward } from './rules.js';
import { answer, quietly } from './telegram.js';

const nonce = () => Math.floor(Math.random() * 36 ** 6).toString(36).padStart(6, '0');

/** Callback data of a fresh egg: e:<sender>:<nonce>:1:<mac> (always < 64 bytes; the `1` is kept so older eggs stay valid). */
export async function newEggData(sender) {
  const n = nonce();
  return `e:${sender}:${n}:1:${await mac(`${sender}:${n}:1`)}`;
}

export async function parseEggData(data) {
  const p = data.split(':');
  if (p.length !== 5 || p[0] !== 'e') return null;
  const [, sender, n, max, tag] = p;
  if (tag !== (await mac(`${sender}:${n}:${max}`))) return null;
  return { sender: Number(sender), key: `${sender}:${n}`, max: 1 };
}

export const eggKeyboard = (data) => ({ inline_keyboard: [[{ text: '🥚 Hatch', callback_data: data }]] });
export const afterHatchKeyboard = () => ({
  inline_keyboard: [[
    { text: '📱 Hatch App', url: `https://t.me/${BOT_USERNAME}?startapp` },
    { text: 'Send 🥚', switch_inline_query: '' },
  ]],
});

const failText = (r) => (r === 'banned' ? 'Your account can not earn right now.' : r === 'supply' ? 'All 1 000 000 000 eggs are out. The game is over 🥚' : 'Already paid.');

/**
 * A tap on an egg's Hatch button.
 * @param clickerNew true when this very tap created the tapper's account (they were never in Egg before)
 */
export async function hatchEgg(q, egg, now, S, clickerNew) {
  const clicker = q.from.id;
  if (clicker === egg.sender) return answer(q, 'You can’t hatch your own egg — send it to someone!', true);

  const senderRow = await db.select().from(users).where(eq(users.tgId, egg.sender)).get();
  // a reply egg: the tapper once sent the sender an egg that paid, and now the sender answers
  const reverse = await db.select().from(pairs).where(and(eq(pairs.sender, clicker), eq(pairs.recipient, egg.sender))).get();
  const rule = friendReward({
    clickerNew, isReply: Boolean(reverse), clickerPremium: Boolean(q.from.is_premium), senderPremium: Boolean(senderRow?.premium),
    friend: S.reward.friend, premium: S.reward.premium,
  });
  if (!rule) return answer(q, 'You are already in Egg — an egg pays only a friend who is new here. Send one to someone who has never hatched!', true);

  await db.insert(eggs).values({ key: egg.key, sender: egg.sender, max: 1, createdAt: now }).onConflictDoNothing().run();
  // the pair: (sender -> tapper) can pay only once, ever
  const pair = await db.insert(pairs).values({ sender: egg.sender, recipient: clicker, ts: now }).onConflictDoNothing().returning().run();
  if (!pair.length) return answer(q, 'This friend already gave you an egg — one egg per friend.', true);
  // one tapper per egg
  const taken = await db.update(eggs).set({ hatched: sql`${eggs.hatched} + 1` }).where(and(eq(eggs.key, egg.key), lt(eggs.hatched, 1))).returning().run();
  if (!taken.length) {
    await db.delete(pairs).where(and(eq(pairs.sender, egg.sender), eq(pairs.recipient, clicker))).run();
    return answer(q, 'This egg has already hatched 🐣');
  }
  const undo = async () => {
    await db.update(eggs).set({ hatched: sql`${eggs.hatched} - 1` }).where(eq(eggs.key, egg.key)).run();
    await db.delete(pairs).where(and(eq(pairs.sender, egg.sender), eq(pairs.recipient, clicker))).run();
  };
  const r = await credit({ tgId: clicker, amount: rule.clicker, kind: 'inline', ref: `egg:${egg.key}:${clicker}`, now });
  if (r !== 'ok' && r !== 'again') {
    await undo();
    return answer(q, failText(r), true);
  }
  await credit({ tgId: egg.sender, amount: rule.sender, kind: 'sender', ref: `snd:${egg.key}:${clicker}`, now });
  await answer(q, `🐣 +${fmtEgg(rule.clicker)} EGG! The sender got +${fmtEgg(rule.sender)}.`);

  const target = q.inline_message_id ? { inline_message_id: q.inline_message_id } : { chat_id: q.message?.chat.id, message_id: q.message?.message_id };
  await quietly(api.editMessageText({ ...target, text: '🐣', parse_mode: 'HTML', reply_markup: afterHatchKeyboard() }));
}
