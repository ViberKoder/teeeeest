// Tasks the owner adds from the panel. Three kinds, each checked on the server:
//   link    — open a link (Telegram can not tell us the player really looked, so it pays on the player's tap; keep rewards small)
//   channel — join a channel or group: the bot asks Telegram (getChatMember), so it must be an administrator there
//   code    — type a secret word (posted in a channel, a stream, a partner's app...)
// A task pays once per player (ledger ref `task:ct<id>:<tg>`), only after the player has played once (like the built-in tasks).
import { api, db } from 'sdk';
import { asc, eq, sql } from 'sdk/db';
import { customTasks } from '../schema.js';
import { credit } from './ledger.js';
import { toUnits } from './settings.js';

export const TYPES = ['link', 'channel', 'code'];
const URL_OK = /^https:\/\/[^\s<>"']{3,300}$/;
const CHAT_OK = /^(@[A-Za-z][A-Za-z0-9_]{3,31}|-100\d{5,15})$/;
const REWARD_OK = /^\d{1,7}(\.\d{1,9})?$/;
export const MAX_TASK_REWARD = 1_000_000n * 1_000_000_000n;

export const taskKey = (id) => `ct${id}`;
export const refOf = (id, tgId) => `task:${taskKey(id)}:${tgId}`;
const norm = (s) => String(s ?? '').toLowerCase().replace(/\s+/g, '');

export const listCustom = (activeOnly = true) =>
  (activeOnly ? db.select().from(customTasks).where(eq(customTasks.active, 1)) : db.select().from(customTasks)).orderBy(asc(customTasks.sort), asc(customTasks.id)).all();

/** Validates a task from the panel. For a channel task it also asks Telegram that the bot can see the members there. */
export async function validateTask(t) {
  const type = String(t.type ?? '');
  if (!TYPES.includes(type)) throw new Error('type: link, channel or code');
  const title = String(t.title ?? '').trim();
  if (title.length < 2 || title.length > 64) throw new Error('title: 2–64 characters');
  const hint = String(t.hint ?? '').trim().slice(0, 140);
  const url = String(t.url ?? '').trim();
  if (url && !URL_OK.test(url)) throw new Error('link: https://…');
  if (type === 'link' && !url) throw new Error('a link task needs a link');
  let chat = String(t.chat ?? '').trim();
  if (type === 'channel') {
    if (/^https:\/\/t\.me\/[A-Za-z][A-Za-z0-9_]{3,31}$/.test(chat)) chat = '@' + chat.split('/').pop();
    if (!CHAT_OK.test(chat)) throw new Error('channel: @username or -100… id');
    try {
      const me = await api.getMe();
      const m = await api.getChatMember({ chat_id: chat, user_id: me.id });
      if (!['administrator', 'creator'].includes(m?.status)) throw new Error('x');
    } catch {
      throw new Error('make the bot an administrator of that channel first (it checks who joined)');
    }
  } else chat = '';
  const code = type === 'code' ? String(t.code ?? '').trim() : '';
  if (type === 'code' && (norm(code).length < 3 || code.length > 64)) throw new Error('code: 3–64 characters');
  const raw = String(t.reward ?? '').trim();
  if (!REWARD_OK.test(raw)) throw new Error('reward: a number of EGG');
  const reward = toUnits(raw);
  if (reward > MAX_TASK_REWARD) throw new Error('reward: at most 1 000 000 EGG');
  return { type, title, hint, url, chat, code, reward: reward.toString(), active: t.active === undefined ? 1 : t.active ? 1 : 0, sort: Number.isInteger(Number(t.sort)) ? Number(t.sort) : 0 };
}

export async function saveTask(input, now) {
  const clean = await validateTask(input);
  if (input.id) {
    const id = Number(input.id);
    const got = await db.update(customTasks).set(clean).where(eq(customTasks.id, id)).returning().run();
    if (!got.length) throw new Error('no such task');
    return { ...clean, id };
  }
  const [row] = await db.insert(customTasks).values({ ...clean, createdAt: now }).returning().run();
  return { ...clean, id: Number(row.id) };
}

/** How many players finished each custom task (from the ledger refs). */
export async function completions() {
  const rows = await db.all(sql`SELECT substr(ref, 8, instr(substr(ref, 8), ':') - 1) AS t, COUNT(*) AS n FROM ledger WHERE kind = 'task' AND ref LIKE 'task:ct%' GROUP BY t`);
  return Object.fromEntries(rows.map((r) => [String(r.t), Number(r.n)]));
}

/** The player's custom tasks, with done flags (the shape lib/tasks.js uses for the built-in ones). Secret codes never leave the server. */
export async function customTaskList(tgId) {
  const rows = await listCustom(true);
  if (!rows.length) return [];
  const done = new Set((await db.all(sql`SELECT ref FROM ledger WHERE tg_id = ${tgId} AND ref LIKE 'task:ct%'`)).map((r) => String(r.ref)));
  return rows.map((t) => ({ id: taskKey(t.id), type: t.type, title: t.title, hint: t.hint, url: t.url || (t.chat.startsWith('@') ? `https://t.me/${t.chat.slice(1)}` : ''), done: done.has(refOf(t.id, tgId)), reward: String(t.reward), custom: true }));
}

/**
 * The player taps "check" on a custom task. Returns { ok, reason? }. `played` must be true (the player earned from playing once),
 * so a fresh account made only to farm tasks gets nothing.
 */
export async function checkCustomTask({ tgId, key, code, played, now }) {
  const m = /^ct(\d{1,9})$/.exec(String(key ?? ''));
  if (!m) return { ok: false, reason: 'unknown-task' };
  const t = await db.select().from(customTasks).where(eq(customTasks.id, Number(m[1]))).get();
  if (!t || !t.active) return { ok: false, reason: 'unknown-task' };
  if (await db.get(sql`SELECT 1 AS x FROM ledger WHERE ref = ${refOf(t.id, tgId)}`)) return { ok: true, again: true };
  if (!played) return { ok: false, reason: 'play-first' };
  if (t.type === 'channel') {
    let status = '';
    try { const cm = await api.getChatMember({ chat_id: t.chat, user_id: tgId }); status = cm?.status === 'restricted' && cm.is_member ? 'member' : cm?.status; } catch { return { ok: false, reason: 'check-failed' }; }
    if (!['member', 'administrator', 'creator'].includes(status)) return { ok: false, reason: 'not-joined' };
  }
  if (t.type === 'code' && norm(code) !== norm(t.code)) return { ok: false, reason: 'wrong-code' };
  const r = await credit({ tgId, amount: BigInt(t.reward), kind: 'task', ref: refOf(t.id, tgId), now });
  if (r === 'banned') return { ok: false, reason: 'banned' };
  if (r === 'supply') return { ok: false, reason: 'supply' };
  return { ok: true };
}
