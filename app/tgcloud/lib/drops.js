// Eggs sent into a CHANNEL: not one-use, but as many activations as the channel has subscribers; only players new to Egg are
// paid (each gets their friend reward, the sender gets theirs per activation, capped per day); after 24 hours the egg bursts.
// The expiry is enforced on every tap (lazy) and by sweepDrops(), which any activity may call.
import { api, db } from 'sdk';
import { and, eq, lt, sql } from 'sdk/db';
import { drops, pairs, users } from '../schema.js';
import { credit, fmtEgg } from './ledger.js';
import { mac } from './mac.js';
import { CHANNEL_EGG_LIFETIME, channelActivations, friendReward } from './rules.js';
import { answer, quietly } from './telegram.js';

const nonce = () => Math.floor(Math.random() * 36 ** 6).toString(36).padStart(6, '0');

/** Callback data of a channel egg: c:<sender>:<nonce>:<mac> */
export async function newDropData(sender) {
  const n = nonce();
  return `c:${sender}:${n}:${await mac(`c:${sender}:${n}`)}`;
}
export async function parseDropData(data) {
  const p = data.split(':');
  if (p.length !== 4 || p[0] !== 'c') return null;
  const [, sender, n, tag] = p;
  if (tag !== (await mac(`c:${sender}:${n}`))) return null;
  return { sender: Number(sender), key: `c${sender}:${n}` };
}

export const dropKeyboard = (data, left) => ({ inline_keyboard: [[{ text: `🥚 Hatch${left != null ? ` · ${left} left` : ''}`, callback_data: data }]] });
const burstKeyboard = () => ({ inline_keyboard: [] });

/** The bot sees its own channel post (it is an administrator there): bind the egg to the channel and size it by subscribers. */
export async function bindDrop({ data, chatId, messageId, now, S }) {
  const egg = await parseDropData(data);
  if (!egg) return null;
  let members = 0;
  try { members = await api.getChatMemberCount({ chat_id: chatId }); } catch { members = 0; }
  const total = members ? channelActivations(members, S.channelMax) : S.channelFallback;
  await db.insert(drops).values({ key: egg.key, sender: egg.sender, chatId, messageId, total, left: total, createdAt: now, expiresAt: now + CHANNEL_EGG_LIFETIME })
    .onConflictDoUpdate({ target: drops.key, set: { chatId, messageId } }).run();
  await quietly(api.editMessageReplyMarkup({ chat_id: chatId, message_id: messageId, reply_markup: dropKeyboard(data, total) }));
  return egg;
}

async function burst(d) {
  const got = await db.update(drops).set({ burst: 1 }).where(and(eq(drops.key, d.key), eq(drops.burst, 0))).returning().run();
  if (!got.length) return;
  const target = d.chatId ? { chat_id: d.chatId, message_id: d.messageId } : d.inlineMessageId ? { inline_message_id: d.inlineMessageId } : null;
  if (target) await quietly(api.editMessageText({ ...target, text: '🐣 The egg burst', reply_markup: burstKeyboard() }));
}

/** Bursts channel eggs whose day is over (a few per call; cheap when there are none). */
export async function sweepDrops(now, limit = 5) {
  const rows = await db.select().from(drops).where(and(eq(drops.burst, 0), lt(drops.expiresAt, now))).limit(limit).all();
  for (const d of rows) await burst(d);
  return rows.length;
}

/** A tap on a channel egg. `isNew` is true when this tap created the tapper's account. */
export async function tapDrop(q, egg, now, S, isNew) {
  const clicker = q.from.id;
  if (clicker === egg.sender) return answer(q, 'This is your egg — your channel members hatch it!', true);
  // the first tap of an egg the bot could not see (not an admin there) creates it with the fallback size
  await db.insert(drops).values({ key: egg.key, sender: egg.sender, inlineMessageId: q.inline_message_id ?? null, total: S.channelFallback, left: S.channelFallback, createdAt: now, expiresAt: now + CHANNEL_EGG_LIFETIME }).onConflictDoNothing().run();
  const d = await db.select().from(drops).where(eq(drops.key, egg.key)).get();
  if (d.burst || now >= d.expiresAt) { await burst(d); return answer(q, 'This egg burst 🐣', true); }
  if (d.left <= 0) return answer(q, 'All activations are taken 🐣', true);
  if (!isNew) return answer(q, 'Channel eggs pay only players new to Egg. You are already in!', true);

  const senderRow = await db.select().from(users).where(eq(users.tgId, egg.sender)).get();
  const rule = friendReward({ clickerNew: true, isReply: false, clickerPremium: Boolean(q.from.is_premium), senderPremium: Boolean(senderRow?.premium), friend: S.reward.friend, premium: S.reward.premium });
  const pair = await db.insert(pairs).values({ sender: egg.sender, recipient: clicker, ts: now }).onConflictDoNothing().returning().run();
  if (!pair.length) return answer(q, 'You already got an egg from this sender.', true);
  const taken = await db.update(drops).set({ left: sql`${drops.left} - 1` }).where(and(eq(drops.key, egg.key), sql`${drops.left} > 0`)).returning().run();
  if (!taken.length) {
    await db.delete(pairs).where(and(eq(pairs.sender, egg.sender), eq(pairs.recipient, clicker))).run();
    return answer(q, 'All activations are taken 🐣', true);
  }
  const left = taken[0].left;
  const r = await credit({ tgId: clicker, amount: rule.clicker, kind: 'inline', ref: `drop:${egg.key}:${clicker}`, now });
  if (r !== 'ok' && r !== 'again') {
    await db.update(drops).set({ left: sql`${drops.left} + 1` }).where(eq(drops.key, egg.key)).run();
    await db.delete(pairs).where(and(eq(pairs.sender, egg.sender), eq(pairs.recipient, clicker))).run();
    return answer(q, r === 'supply' ? 'All 1 000 000 000 eggs are out.' : 'Your account can not earn right now.', true);
  }
  // the sender's daily ceiling on channel eggs: a farm of new accounts can not pay one sender without limit
  const day = now - (now % 86400);
  const earned = await db.get(sql`SELECT CAST(COALESCE(SUM(amount), 0) AS TEXT) AS s FROM ledger WHERE tg_id = ${egg.sender} AND kind = 'chsender' AND ts >= ${day}`);
  if (BigInt(earned?.s ?? '0') + rule.sender <= S.channelSenderDaily) {
    await credit({ tgId: egg.sender, amount: rule.sender, kind: 'chsender', ref: `chs:${egg.key}:${clicker}`, now });
  }
  await answer(q, `🐣 +${fmtEgg(rule.clicker)} EGG!`);
  if (left === 0) await burst({ ...d, left: 0 });
  else if (now - d.editedAt >= 3) {
    const claimed = await db.update(drops).set({ editedAt: now }).where(and(eq(drops.key, egg.key), lt(drops.editedAt, now - 2))).returning().run();
    if (claimed.length) {
      const target = d.chatId ? { chat_id: d.chatId, message_id: d.messageId } : { inline_message_id: d.inlineMessageId ?? q.inline_message_id };
      await quietly(api.editMessageReplyMarkup({ ...target, reply_markup: dropKeyboard(q.data, left) }));
    }
  }
}
