// "Send egg" to a friend in a chat (inline mode). The final rules (see lib/rules.js):
//  - the friend must be NEW to Egg, or this is the one reply egg of a pair that already paid the other way;
//  - a (sender, recipient) pair earns only once, ever (unique row in `pairs`);
//  - Premium pays 3 instead of 1 on the Premium side; never more.
// An egg that pays nothing for this tapper is NOT used up: it stays hatchable by someone it does pay.
//
// Kinds: a plain egg pays EGG; a golden, diamond or Cocoon egg pays its OWN token (a kind of the Egg SFT-Jetton) under the same
// rules. Rare eggs come out of the sender's tray (lib/tray.js): taken when the message is prepared in the app or chosen in inline
// mode, or at the first paying tap when neither happened. An egg nobody hatched in time flies back to the tray.
import { api, db } from 'sdk';
import { and, eq, lt, sql } from 'sdk/db';
import { eggs, pairs, users } from '../schema.js';
import { BOT_USERNAME } from './config.js';
import { credit, creditKind, fmtEgg, fmtKind, toKindUnits } from './ledger.js';
import { mac } from './mac.js';
import { eggMessage, getKinds, KIND_BY_ID, KIND_ID, KIND_META, kindRow } from './kinds.js';
import { friendReward } from './rules.js';
import { answer, quietly } from './telegram.js';
import { give, needsTray, returnEgg, take } from './tray.js';

const nonce = () => Math.floor(Math.random() * 36 ** 6).toString(36).padStart(6, '0');

/** Callback data of a fresh egg: e:<sender>:<nonce>:<kind id>:<mac> (always < 64 bytes; older eggs carry `1`, the plain egg). */
export async function newEggData(sender, kind = 'egg') {
  const n = nonce();
  const k = KIND_ID[kind] ?? 1;
  return `e:${sender}:${n}:${k}:${await mac(`${sender}:${n}:${k}`)}`;
}

export async function parseEggData(data) {
  const p = data.split(':');
  if (p.length !== 5 || p[0] !== 'e') return null;
  const [, sender, n, k, tag] = p;
  if (!KIND_BY_ID[k]) return null;
  if (tag !== (await mac(`${sender}:${n}:${k}`))) return null;
  return { sender: Number(sender), key: `${sender}:${n}`, max: 1, kind: KIND_BY_ID[k] };
}

export const eggKeyboard = (data, kind = 'egg') => ({ inline_keyboard: [[{ text: KIND_META[kind]?.button ?? '🥚 Hatch', callback_data: data }]] });

/** The inline result / prepared message of an egg: one big (animated, if configured) emoji with the Hatch button. */
export async function eggResult(sender, kind, S, id) {
  const data = await newEggData(sender, kind);
  const m = eggMessage(kind, await getKinds());
  return {
    data,
    result: {
      type: 'article', id: id ?? data, title: KIND_META[kind].name,
      input_message_content: { message_text: m.text, ...(m.entities ? { entities: m.entities } : {}) },
      reply_markup: eggKeyboard(data, kind),
    },
  };
}

/** Takes the egg out of the sender's tray and records it as sent (the app's share, or a chosen inline result). */
export async function reserveEgg(egg, now, S, inlineMessageId = null) {
  void inlineMessageId;
  const existing = await db.select().from(eggs).where(eq(eggs.key, egg.key)).get();
  if (existing) return existing.reserved === 1 || !needsTray(egg.kind, S);
  const need = needsTray(egg.kind, S);
  if (need && !(await take(egg.sender, egg.kind))) return false;
  const put = await db.insert(eggs).values({ key: egg.key, sender: egg.sender, max: 1, kind: KIND_ID[egg.kind], reserved: need ? 1 : 0, createdAt: now }).onConflictDoNothing().returning().run();
  if (!put.length && need) await give(egg.sender, egg.kind);
  return true;
}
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
  const kind = egg.kind ?? 'egg';
  const kinds = await getKinds();
  const [friend, premium] = kind === 'egg' ? [S.reward.friend, S.reward.premium] : rareReward(kinds, kind);
  const rule = friendReward({
    clickerNew, isReply: Boolean(reverse), clickerPremium: Boolean(q.from.is_premium), senderPremium: Boolean(senderRow?.premium),
    friend, premium,
  });
  if (!rule) return answer(q, 'You are already in Egg — an egg pays only a friend who is new here. Send one to someone who has never hatched!', true);

  // a rare egg that was never taken out of the sender's tray is taken now; an egg that flew back (or was cancelled) is gone
  const row = await db.select().from(eggs).where(eq(eggs.key, egg.key)).get();
  if (row?.returned) return answer(q, 'This egg flew back to its sender 🪺', true);
  if (row?.reserved && !row.hatched && now - row.createdAt > S.tray.returnAfter) {
    await returnEgg(row);
    return answer(q, 'This egg waited too long and flew back to its sender 🪺', true);
  }
  let tookNow = false;
  if (!row) {
    if (needsTray(kind, S)) {
      if (!(await take(egg.sender, kind))) return answer(q, `The sender has no ${KIND_META[kind].name.toLowerCase()}s left. Ask them for another egg!`, true);
      tookNow = true;
    }
    const put = await db.insert(eggs).values({ key: egg.key, sender: egg.sender, max: 1, kind: KIND_ID[kind], reserved: tookNow ? 1 : 0, createdAt: now }).onConflictDoNothing().returning().run();
    if (!put.length && tookNow) { await give(egg.sender, kind); tookNow = false; }
  }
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
  const pay = (tgId, amount, event, ref) => (kind === 'egg'
    ? credit({ tgId, amount, kind: event, ref, now })
    : creditKind({ tgId, kind: KIND_ID[kind], amount, event, ref, now, cap: S.kindCap[kind] }));
  const r = await pay(clicker, rule.clicker, 'inline', `egg:${egg.key}:${clicker}`);
  if (r !== 'ok' && r !== 'again') {
    await undo();
    return answer(q, r === 'supply' && kind !== 'egg' ? `All ${KIND_META[kind].name.toLowerCase()}s are out 🥚` : failText(r), true);
  }
  await pay(egg.sender, rule.sender, 'sender', `snd:${egg.key}:${clicker}`);
  const unit = kind === 'egg' ? 'EGG' : KIND_META[kind].name;
  const fmt = (a) => (kind === 'egg' ? fmtEgg(a) : fmtKind(a, KIND_ID[kind]));
  await answer(q, `🐣 +${fmt(rule.clicker)} ${unit}! The sender got +${fmt(rule.sender)}.`);

  const target = q.inline_message_id ? { inline_message_id: q.inline_message_id } : { chat_id: q.message?.chat.id, message_id: q.message?.message_id };
  const m = eggMessage(kind, kinds, true);
  await quietly(api.editMessageText({ ...target, text: m.text, ...(m.entities ? { entities: m.entities } : {}), reply_markup: afterHatchKeyboard() }));
}

/** What one hatch of a rare kind pays each side: the panel's amount for the kind (the same with Premium). */
export const rareReward = (kinds, kind) => { const a = toKindUnits(kindRow(kinds, kind)?.amount ?? '1', KIND_ID[kind]); return [a, a]; };

/** The line under an egg in the inline results: what hatching it pays, and how many the player holds. */
export function describeKind(kind, S, have, kinds) {
  if (kind === 'egg') return `A friend new to Egg hatches it: you both get +${fmtEgg(S.reward.friend)} EGG (+${fmtEgg(S.reward.premium)} with Premium)${needsTray('egg', S) ? ` · ${have} in your tray` : ''}`;
  const [a] = rareReward(kinds, kind);
  return `${have} in your tray · you both get +${fmtKind(a, KIND_ID[kind])} ${KIND_META[kind].name} token`;
}

