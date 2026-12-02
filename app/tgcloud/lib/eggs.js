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
import { eggMessage, getKinds, KIND_BY_ID, KIND_ID, KIND_META, kindRow, rollGameKind } from './kinds.js';
import { hatchRule } from './rules.js';
import { answer, quietly } from './telegram.js';
import { give, refill, take } from './tray.js';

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
  void kind; // every egg goes out plain: its kind is rolled when it hatches
  kind = 'egg';
  const data = await newEggData(sender, kind);
  const m = { text: '🥚' };
  return {
    data,
    result: {
      type: 'article', id: id ?? data, title: KIND_META[kind].name,
      input_message_content: { message_text: m.text, ...(m.entities ? { entities: m.entities } : {}) },
      reply_markup: eggKeyboard(data, kind),
    },
  };
}

/** Sending takes nothing any more: an egg costs the sender one tray egg only when a player already in Egg hatches it. */
export async function reserveEgg() {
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
 * A tap on an egg's Hatch button. The egg was sent as a plain 🥚: its kind (egg, golden, diamond, Cocoon) is rolled HERE, once, by
 * the weights in Admin → Eggs. A newcomer hatches for free; a player already in Egg hatches for one egg of the sender's tray.
 * @param clickerNew true when this very tap created the tapper's account (they were never in Egg before)
 */
export async function hatchEgg(q, egg, now, S, clickerNew) {
  const clicker = q.from.id;
  if (clicker === egg.sender) return answer(q, 'You can’t hatch your own egg — send it to someone!', true);

  const row = await db.select().from(eggs).where(eq(eggs.key, egg.key)).get();
  if (row?.hatched) return answer(q, 'This egg has already hatched 🐣');
  if (row?.returned) return answer(q, 'This egg flew back to its sender 🪺', true);

  const senderRow = await db.select().from(users).where(eq(users.tgId, egg.sender)).get();
  // a reply egg: the tapper once sent the sender an egg that paid, and now the sender answers
  const reverse = await db.select().from(pairs).where(and(eq(pairs.sender, clicker), eq(pairs.recipient, egg.sender))).get();
  const kinds = await getKinds();
  // the kind: rolled at the first tap and kept with the egg (an old egg sent with a kind keeps it)
  const kind = row ? (KIND_BY_ID[row.kind] ?? 'egg') : (egg.kind && egg.kind !== 'egg' ? egg.kind : rollGameKind(kinds));
  const [friend, premium] = kind === 'egg' ? [S.reward.friend, S.reward.premium] : rareReward(kinds, kind);
  const rule = hatchRule({
    clickerNew, isReply: Boolean(reverse), clickerPremium: Boolean(q.from.is_premium), senderPremium: Boolean(senderRow?.premium),
    friend, premium,
  });
  const spends = rule.spends && !S.tray.unlimited;

  if (!row) await db.insert(eggs).values({ key: egg.key, sender: egg.sender, max: 1, kind: KIND_ID[kind], reserved: 0, createdAt: now }).onConflictDoNothing().run();
  // a free hatch (newcomer or reply egg): the pair (sender -> tapper) pays only once, ever
  if (!rule.spends) {
    const pair = await db.insert(pairs).values({ sender: egg.sender, recipient: clicker, ts: now }).onConflictDoNothing().returning().run();
    if (!pair.length) return answer(q, 'This friend already gave you an egg — one egg per friend.', true);
  }
  const unpair = () => (rule.spends ? null : db.delete(pairs).where(and(eq(pairs.sender, egg.sender), eq(pairs.recipient, clicker))).run());
  // one tapper per egg
  const taken = await db.update(eggs).set({ hatched: sql`${eggs.hatched} + 1` }).where(and(eq(eggs.key, egg.key), lt(eggs.hatched, 1))).returning().run();
  if (!taken.length) { await unpair(); return answer(q, 'This egg has already hatched 🐣'); }
  const unhatch = () => db.update(eggs).set({ hatched: sql`${eggs.hatched} - 1` }).where(eq(eggs.key, egg.key)).run();
  // a player already in Egg: the hatch costs the sender one egg from their tray
  if (spends) {
    await refill(egg.sender, now, S);
    if (!(await take(egg.sender, 'egg'))) {
      await unhatch();
      return answer(q, 'The sender is out of eggs for players already in Egg. Their tray refills every few hours — or ask a friend who is new here!', true);
    }
  }
  const undo = async () => { await unhatch(); await unpair(); if (spends) await give(egg.sender, 'egg'); };
  const pay = (tgId, amount, event, ref) => (kind === 'egg'
    ? credit({ tgId, amount, kind: event, ref, now })
    : creditKind({ tgId, kind: KIND_ID[kind], amount, event, ref, now, cap: S.kindCap[kind] }));
  const r = await pay(clicker, rule.clicker, 'inline', `egg:${egg.key}:${clicker}`);
  if (r !== 'ok' && r !== 'again') {
    await undo();
    return answer(q, r === 'supply' && kind !== 'egg' ? `All ${KIND_META[kind].name.toLowerCase()}s are out 🥚` : failText(r), true);
  }
  await pay(egg.sender, rule.sender, 'sender', `snd:${egg.key}:${clicker}`);
  const unit = kind === 'egg' ? 'EGG' : `${KIND_META[kind].name} token`;
  const fmt = (a) => (kind === 'egg' ? fmtEgg(a) : fmtKind(a, KIND_ID[kind]));
  const what = kind === 'egg' ? '🐣' : `${KIND_META[kind].emoji} ${KIND_META[kind].name}!`;
  await answer(q, `${what} +${fmt(rule.clicker)} ${unit}! The sender got +${fmt(rule.sender)}.`, kind !== 'egg');

  // the message turns into the egg that came out: the kind's (animated) emoji, big
  const target = q.inline_message_id ? { inline_message_id: q.inline_message_id } : { chat_id: q.message?.chat.id, message_id: q.message?.message_id };
  const m = kind === 'egg' && !kindRow(kinds, 'egg')?.customEmojiId ? { text: '🐣' } : eggMessage(kind, kinds);
  await quietly(api.editMessageText({ ...target, text: m.text, ...(m.entities ? { entities: m.entities } : {}), reply_markup: afterHatchKeyboard() }));
}

/** What one hatch of a rare kind pays each side: the panel's amount for the kind (the same with Premium). */
export const rareReward = (kinds, kind) => { const a = toKindUnits(kindRow(kinds, kind)?.amount ?? '1', KIND_ID[kind]); return [a, a]; };

/** The line under an egg in the inline results: what hatching it pays, and how many the player holds. */
export function describeKind(kind, S, have, kinds) {
  if (kind === 'egg') return `Free for friends new to Egg${S.tray.unlimited ? '' : ` · ${have} left for players already in Egg`} · it hatches as an egg, golden, diamond or Cocoon`;
  const [a] = rareReward(kinds, kind);
  return `${have} in your tray · you both get +${fmtKind(a, KIND_ID[kind])} ${KIND_META[kind].name} token`;
}

