// Kinds of eggs: the regular egg, golden, diamond and cocoon. Each drop picks one at random by weight (set in the owner's panel).
// `id` is the kind id in the SFT-Jetton contract (multi-jetton/, sdk KIND), so what the game pays maps 1:1 to the on-chain kind.
import { db } from 'sdk';
import { eggKinds } from '../schema.js';

export const DEFAULT_KINDS = [
  { id: 1, slug: 'egg', name: 'Egg', emoji: '🥚', customEmojiId: '', weight: 8900, amount: '1', enabled: 1, sort: 1 },
  { id: 2, slug: 'gold', name: 'Golden egg', emoji: '🌟', customEmojiId: '', weight: 900, amount: '1', enabled: 1, sort: 2 },
  { id: 3, slug: 'diamond', name: 'Diamond egg', emoji: '💎', customEmojiId: '', weight: 150, amount: '1', enabled: 1, sort: 3 },
  { id: 4, slug: 'cocoon', name: 'Cocoon', emoji: '🪺', customEmojiId: '', weight: 50, amount: '1', enabled: 1, sort: 4 },
];

const SLUG = /^[a-z][a-z0-9_]{1,23}$/;
const EMOJI_ID = /^\d{5,25}$/;
const AMOUNT = /^\d{1,12}(\.\d{1,9})?$/;
export const MAX_WEIGHT = 1_000_000;

let cache = null;
/** All kinds (defaults overridden by the panel's rows), sorted. Cached for a few seconds: every drop reads it. */
export async function getKinds() {
  if (cache && Date.now() - cache.at < 3000) return cache.v;
  const rows = await db.select().from(eggKinds).all();
  const byId = new Map(DEFAULT_KINDS.map((k) => [k.id, { ...k }]));
  for (const r of rows) byId.set(Number(r.id), { id: Number(r.id), slug: r.slug, name: r.name, emoji: r.emoji, customEmojiId: r.customEmojiId, weight: Number(r.weight), amount: r.amount, enabled: Number(r.enabled), sort: Number(r.sort) });
  const v = [...byId.values()].sort((a, b) => a.sort - b.sort || a.id - b.id);
  cache = { at: Date.now(), v };
  return v;
}
export const forgetKinds = () => { cache = null; };

/** Chance of each enabled kind, in percent (for the panel and the players' "drop rates" screen). */
export function chances(kinds) {
  const on = kinds.filter((k) => k.enabled && k.weight > 0);
  const sum = on.reduce((s, k) => s + k.weight, 0);
  return Object.fromEntries(kinds.map((k) => [k.id, k.enabled && sum ? (k.weight / sum) * 100 : 0]));
}

/** Picks a kind by weight. `rand` in [0, 1) (crypto random by default). */
export function rollKind(kinds, rand = cryptoRandom()) {
  const on = kinds.filter((k) => k.enabled && k.weight > 0);
  const sum = on.reduce((s, k) => s + k.weight, 0);
  if (!sum) return kinds.find((k) => k.id === 1) ?? kinds[0];
  let x = rand * sum;
  for (const k of on) {
    if (x < k.weight) return k;
    x -= k.weight;
  }
  return on[on.length - 1];
}

function cryptoRandom() {
  const a = new Uint32Array(1);
  globalThis.crypto.getRandomValues(a);
  return a[0] / 2 ** 32;
}

/** Checks one kind from the panel; throws a readable message. Returns the clean row. */
export function validateKind(k) {
  const id = Number(k.id);
  if (!Number.isInteger(id) || id < 1 || id > 0xffffffff) throw new Error('kind id: 1…4294967295');
  const slug = String(k.slug ?? '').trim();
  if (!SLUG.test(slug)) throw new Error('slug: latin letters, digits, _ (2–24)');
  const name = String(k.name ?? '').trim();
  if (name.length < 1 || name.length > 32) throw new Error('name: 1–32 characters');
  const emoji = String(k.emoji ?? '').trim();
  if ([...emoji].length > 8) throw new Error('emoji: at most 8 characters');
  const customEmojiId = String(k.customEmojiId ?? '').trim();
  if (customEmojiId && !EMOJI_ID.test(customEmojiId)) throw new Error('custom emoji id: digits only');
  const weight = Number(k.weight);
  if (!Number.isInteger(weight) || weight < 0 || weight > MAX_WEIGHT) throw new Error(`weight: whole number 0…${MAX_WEIGHT}`);
  const amount = String(k.amount ?? '1').trim();
  if (!AMOUNT.test(amount)) throw new Error('amount: a number');
  return { id, slug, name, emoji, customEmojiId, weight, amount, enabled: k.enabled ? 1 : 0, sort: Number.isInteger(Number(k.sort)) ? Number(k.sort) : 0 };
}

/** Saves the whole list at once (validated first: a bad row must not leave the others half applied). */
export async function saveKinds(list, now) {
  const clean = list.map(validateKind);
  if (new Set(clean.map((k) => k.id)).size !== clean.length) throw new Error('two kinds with the same id');
  if (new Set(clean.map((k) => k.slug)).size !== clean.length) throw new Error('two kinds with the same slug');
  if (!clean.some((k) => k.enabled && k.weight > 0)) throw new Error('at least one kind must be able to drop');
  // slugs are unique: clear the old rows first, then write the new list
  await db.delete(eggKinds).run();
  for (const k of clean) await db.insert(eggKinds).values({ ...k, updatedAt: now }).run();
  cache = null;
  return clean;
}

/** The text form of a kind for a message: the animated custom emoji when it has one (needs parse_mode HTML). */
export const kindEmojiHtml = (k) => (k.customEmojiId ? `<tg-emoji emoji-id="${k.customEmojiId}">${k.emoji || '🥚'}</tg-emoji>` : k.emoji || '🥚');

// ---- the game's names for the kinds (the eggapp design uses these keys; the ids are the contract's) ----
export const KINDS = ['egg', 'golden', 'diamond', 'cocoon'];
export const KIND_ID = { egg: 1, golden: 2, diamond: 3, cocoon: 4 };
export const KIND_BY_ID = { 1: 'egg', 2: 'golden', 3: 'diamond', 4: 'cocoon' };

/** Text of the message parts that are not set in the panel: what the egg is called and what its Hatch button says. */
export const KIND_META = {
  egg: { name: 'Egg', one: 'an egg', emoji: '🥚', hatched: '🐣', button: '🥚 Hatch' },
  golden: { name: 'Golden egg', one: 'a golden egg', emoji: '🌟', hatched: '🐣', button: '🌟 Hatch the golden egg' },
  diamond: { name: 'Diamond egg', one: 'a diamond egg', emoji: '💎', hatched: '🐣', button: '💎 Hatch the diamond egg' },
  cocoon: { name: 'Cocoon egg', one: 'a Cocoon egg', emoji: '🪺', hatched: '🐣', button: '🪺 Hatch the Cocoon egg' },
};

/** The panel's row for a game kind (weight, emoji, animated emoji id, amount). */
export const kindRow = (kinds, kind) => kinds.find((k) => k.id === KIND_ID[kind]) ?? DEFAULT_KINDS.find((k) => k.id === KIND_ID[kind]);

/** Rolls the kind of a dropped egg by the panel's weights; returns the game key ('egg' | 'golden' | 'diamond' | 'cocoon'). */
export function rollGameKind(kinds, rand) {
  const k = rollKind(kinds.filter((x) => KIND_BY_ID[x.id]), rand === undefined ? undefined : rand);
  return KIND_BY_ID[k?.id] ?? 'egg';
}

/**
 * The message of an egg: a single emoji, so Telegram shows it big, animated when the panel has a custom emoji id for the kind.
 * Hatched eggs turn into 🐣. Entities, not HTML, so it works in inline results and prepared messages alike.
 */
export function eggMessage(kind, kinds, hatched = false) {
  const row = kindRow(kinds ?? [], kind);
  if (hatched) return { text: KIND_META[kind]?.hatched ?? '🐣' };
  const char = row?.emoji || KIND_META[kind]?.emoji || '🥚';
  if (!row?.customEmojiId) return { text: char };
  return { text: char, entities: [{ type: 'custom_emoji', offset: 0, length: char.length, custom_emoji_id: String(row.customEmojiId) }] };
}
