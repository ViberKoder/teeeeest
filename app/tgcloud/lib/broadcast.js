// Messages from the owner to the players. A broadcast is sent in steps of STEP messages (Telegram allows about 30 a second):
// every step takes a short lock, reads the next players after `cursor` (Telegram ids ascending) and moves the cursor past them,
// so a retried or doubled step never sends anybody the same message twice. The panel drives the steps while it is open.
import { api, db } from 'sdk';
import { and, desc, eq, lt, sql } from 'sdk/db';
import { broadcasts } from '../schema.js';

export const AUDIENCES = { all: 'all players', wallet: 'players with a linked wallet', squad: 'players in a squad', premium: 'Telegram Premium players' };
export const STEP = 25;
const LOCK = 60;
const URL_OK = /^https:\/\/[^\s<>"']{3,300}$/;

// one literal query per audience: the Serverless SQL tag takes values, not SQL fragments
export async function audienceSize(aud) {
  const r = aud === 'wallet' ? await db.get(sql`SELECT COUNT(*) AS n FROM users WHERE banned = 0 AND verified = 1`)
    : aud === 'squad' ? await db.get(sql`SELECT COUNT(*) AS n FROM users WHERE banned = 0 AND squad > 0`)
    : aud === 'premium' ? await db.get(sql`SELECT COUNT(*) AS n FROM users WHERE banned = 0 AND premium = 1`)
    : await db.get(sql`SELECT COUNT(*) AS n FROM users WHERE banned = 0`);
  return Number(r?.n ?? 0);
}
const nextBatch = (aud, after, n) =>
  aud === 'wallet' ? db.all(sql`SELECT tg_id AS id FROM users WHERE tg_id > ${after} AND banned = 0 AND verified = 1 ORDER BY tg_id LIMIT ${n}`)
  : aud === 'squad' ? db.all(sql`SELECT tg_id AS id FROM users WHERE tg_id > ${after} AND banned = 0 AND squad > 0 ORDER BY tg_id LIMIT ${n}`)
  : aud === 'premium' ? db.all(sql`SELECT tg_id AS id FROM users WHERE tg_id > ${after} AND banned = 0 AND premium = 1 ORDER BY tg_id LIMIT ${n}`)
  : db.all(sql`SELECT tg_id AS id FROM users WHERE tg_id > ${after} AND banned = 0 ORDER BY tg_id LIMIT ${n}`);

/** Checks the text (Telegram HTML), the optional button and the audience. */
export function validateBroadcast(b) {
  const text = String(b.text ?? '').trim();
  if (text.length < 1 || text.length > 4000) throw new Error('text: 1–4000 characters');
  const buttonText = String(b.buttonText ?? '').trim();
  const buttonUrl = String(b.buttonUrl ?? '').trim();
  if (!!buttonText !== !!buttonUrl) throw new Error('a button needs both a label and a link');
  if (buttonText.length > 40) throw new Error('button label: at most 40 characters');
  if (buttonUrl && !URL_OK.test(buttonUrl)) throw new Error('button link: https://…');
  const audience = String(b.audience ?? 'all');
  if (!AUDIENCES[audience]) throw new Error('unknown audience');
  return { text, buttonText, buttonUrl, audience };
}

export const message = (b, chatId) => ({
  chat_id: chatId,
  text: b.text,
  parse_mode: 'HTML',
  link_preview_options: { is_disabled: true },
  ...(b.buttonUrl ? { reply_markup: { inline_keyboard: [[{ text: b.buttonText, url: b.buttonUrl }]] } } : {}),
});

export async function createBroadcast(input, by, now) {
  const b = validateBroadcast(input);
  const [row] = await db.insert(broadcasts).values({ ...b, status: 'ready', total: await audienceSize(b.audience), createdBy: by, createdAt: now }).returning().run();
  return db.select().from(broadcasts).where(eq(broadcasts.id, Number(row.id))).get();
}

export const listBroadcasts = (limit = 20) => db.select().from(broadcasts).orderBy(desc(broadcasts.id)).limit(limit).all();

/** Sends the next step of a broadcast. Returns the row after the step (status 'done' once everybody was reached). */
export async function stepBroadcast(id, now, step = STEP) {
  // the lock: only one step of one broadcast runs at a time
  const got = await db.update(broadcasts).set({ lockUntil: now + LOCK, status: 'running' })
    .where(and(eq(broadcasts.id, id), lt(broadcasts.lockUntil, now), sql`${broadcasts.status} IN ('ready', 'running')`)).returning().run();
  if (!got.length) return (await db.select().from(broadcasts).where(eq(broadcasts.id, id)).get()) ?? null;
  // read the row back with select(): `.returning()` rows may carry raw column names (button_url), select() maps them
  const b = await db.select().from(broadcasts).where(eq(broadcasts.id, id)).get();
  const rows = await nextBatch(b.audience, b.cursor, step);
  let sent = 0, failed = 0, cursor = b.cursor;
  for (const r of rows) {
    cursor = Number(r.id); // moved before sending: a crash mid-step skips a player rather than messaging them twice
    try { await api.sendMessage(message(b, cursor)); sent++; } catch { failed++; }
  }
  const done = rows.length < step;
  await db.update(broadcasts).set({
    cursor, sent: sql`${broadcasts.sent} + ${sent}`, failed: sql`${broadcasts.failed} + ${failed}`, lockUntil: 0,
    status: done ? 'done' : 'running', ...(done ? { finishedAt: now } : {}),
  }).where(eq(broadcasts.id, id)).run();
  return db.select().from(broadcasts).where(eq(broadcasts.id, id)).get();
}

export async function pauseBroadcast(id, paused) {
  await db.update(broadcasts).set({ status: paused ? 'paused' : 'running', lockUntil: 0 })
    .where(and(eq(broadcasts.id, id), sql`${broadcasts.status} != 'done'`)).run();
}
