// Squads: teams players create inside the app. A squad's weekly score is the EGG its members EARNED BY PLAYING (hatching, eggs, forwards)
// while they were in it: every ledger row remembers the squad at that moment, so switching late can not steal a win. Tasks and prizes
// do not count (they would feed back into the score). The three best squads of a finished week pay EVERY member who scored for them;
// payouts go through credit(), so they obey the 1 billion cap, and each has a unique ref, so a retried settlement never pays twice.
import { db } from 'sdk';
import { sql } from 'sdk/db';
import { credit } from './ledger.js';
import { getSettings } from './settings.js';
import { displayName, namesHidden } from './profile.js';

/** Ledger kinds that score for a squad and for the leaderboard (playing, not tasks or prizes). */
export const SCORED = ['post', 'inline', 'sender', 'chsender', 'forward'];
// (the list is repeated as plain SQL text below: the Serverless SQL tag takes values, not fragments)

export const NAME = /^[\p{L}\p{N}][\p{L}\p{N} _.\-]{1,22}[\p{L}\p{N}]$/u;
export const LINK = /^https:\/\/t\.me\/[A-Za-z0-9_+\/-]{3,64}$/;
export const COOLDOWN = 86400;
export const MAX_MEMBERS = 5000;
export const CREATE_PER_DAY = 300;
const SETTLE_CHUNK = 150; // payouts per request: a big squad is paid over several calls, never in one long one

/** Monday-based week index (the Unix epoch was a Thursday). */
export const weekOf = (now) => Math.floor((now - 4 * 86400) / 604800);
export const weekStart = (week) => week * 604800 + 4 * 86400;
export const weekEnd = (week) => (week + 1) * 604800 + 4 * 86400;

const mem = new Map(); // small per-instance cache: boards are read far more often than they change
const cached = async (key, ttl, make) => {
  const hit = mem.get(key);
  if (hit && Date.now() - hit.at < ttl) return hit.v;
  const v = await make();
  mem.set(key, { at: Date.now(), v });
  if (mem.size > 200) mem.clear();
  return v;
};
export const forgetBoards = () => mem.clear();

/** The squads of one week, best first (only squads that still have members). */
export function squadBoard(week, limit = 20) {
  return cached(`board:${week}:${limit}`, 20_000, async () => {
    const a = weekStart(week), b = weekEnd(week);
    const rows = await db.all(sql`SELECT s.id AS id, s.name AS name, s.link AS link,
        (SELECT COUNT(*) FROM users u WHERE u.squad = s.id) AS members,
        CAST(COALESCE((SELECT SUM(l.amount) FROM ledger l WHERE l.squad = s.id AND l.ts >= ${a} AND l.ts < ${b} AND l.kind IN ('post', 'inline', 'sender', 'chsender', 'forward')), 0) AS TEXT) AS score
      FROM squads s WHERE (SELECT COUNT(*) FROM users u WHERE u.squad = s.id) > 0
      ORDER BY CAST(score AS INTEGER) DESC, members DESC, s.id LIMIT ${limit}`);
    return rows.map((r, i) => ({ rank: i + 1, id: Number(r.id), name: r.name, link: r.link || null, members: Number(r.members), score: String(r.score) }));
  });
}

export async function squadOf(id, week) {
  if (!id) return null;
  const s = await db.get(sql`SELECT id, name, link, owner_id AS owner FROM squads WHERE id = ${id}`);
  if (!s) return null;
  const a = weekStart(week), b = weekEnd(week);
  const m = await db.get(sql`SELECT COUNT(*) AS n FROM users WHERE squad = ${id}`);
  const sc = await db.get(sql`SELECT CAST(COALESCE(SUM(amount), 0) AS TEXT) AS s FROM ledger WHERE squad = ${id} AND ts >= ${a} AND ts < ${b} AND kind IN ('post', 'inline', 'sender', 'chsender', 'forward')`);
  const rank = (await squadBoard(week, 200)).find((r) => r.id === Number(id))?.rank ?? null;
  return { id: Number(s.id), name: s.name, link: s.link || null, owner: Number(s.owner), members: Number(m?.n ?? 0), score: String(sc?.s ?? '0'), rank };
}

/** The best contributors of a squad this week (the shared rating inside a team). Usernames are public Telegram handles. */
export async function squadMembers(id, week, limit = 10) {
  if (!id) return [];
  const a = weekStart(week), b = weekEnd(week);
  const rows = await db.all(sql`SELECT u.tg_id AS id, u.username AS username, u.name AS name, u.photo AS photo,
      CAST(COALESCE(SUM(l.amount), 0) AS TEXT) AS score
    FROM users u LEFT JOIN ledger l ON l.tg_id = u.tg_id AND l.squad = ${id} AND l.ts >= ${a} AND l.ts < ${b} AND l.kind IN ('post', 'inline', 'sender', 'chsender', 'forward')
    WHERE u.squad = ${id} GROUP BY u.tg_id ORDER BY CAST(score AS INTEGER) DESC, u.tg_id LIMIT ${limit}`);
  const hide = await namesHidden();
  return rows.map((r, i) => ({ rank: i + 1, id: Number(r.id), name: displayName(r, hide), photo: r.photo || null, score: String(r.score) }));
}

/** Pays the finished week: the top three squads (fixed once, the first time anybody looks), every member who scored for them, in chunks. */
export async function settleSquads(now) {
  const prev = weekOf(now) - 1;
  const key = `squadtop:${prev}`;
  const done = `squaddone:${prev}`;
  if (await db.get(sql`SELECT 1 AS x FROM settings WHERE key = ${done}`)) return null;
  // the winners are decided once: whoever gets here first writes them, everybody else reads the same list
  const board = (await squadBoard(prev, 3)).filter((s) => BigInt(s.score) > 0n).map((s) => s.id);
  await db.run(sql`INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES (${key}, ${JSON.stringify(board)}, ${now})`);
  const top = JSON.parse((await db.get(sql`SELECT value AS v FROM settings WHERE key = ${key}`)).v);
  const S = await getSettings();
  const a = weekStart(prev), b = weekEnd(prev);
  let budget = SETTLE_CHUNK;
  for (let i = 0; i < top.length && budget > 0; i++) {
    const prize = S.squadPrize[i];
    if (prize <= 0n) continue;
    const todo = await db.all(sql`SELECT DISTINCT l.tg_id AS id FROM ledger l
      WHERE l.squad = ${top[i]} AND l.ts >= ${a} AND l.ts < ${b} AND l.kind IN ('post', 'inline', 'sender', 'chsender', 'forward')
        AND NOT EXISTS (SELECT 1 FROM ledger p WHERE p.ref = ${`squad:${prev}:${top[i]}:`} || l.tg_id)
      LIMIT ${budget}`);
    for (const r of todo) {
      await credit({ tgId: Number(r.id), amount: prize, kind: 'squadprize', ref: `squad:${prev}:${top[i]}:${r.id}`, now });
      budget--;
    }
  }
  // budget left over means every query came back short: nobody is waiting for a prize any more
  if (budget > 0) await db.run(sql`INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES (${done}, ${String(now)}, ${now})`);
  return top;
}

/** The players' leaderboard: what each earned by playing, this week or ever. Cached: the top changes slowly. */
export async function leaderboard(scope, now, limit = 50) {
  const week = weekOf(now);
  const hide = await namesHidden();
  return cached(`${hide ? 'anon' : 'named'}:players:${scope}:${week}:${limit}`, 60_000, async () => {
    const a = scope === 'all' ? 0 : weekStart(week);
    const rows = await db.all(sql`SELECT l.tg_id AS id, u.username AS username, u.name AS name, u.photo AS photo, u.premium AS premium, CAST(SUM(l.amount) AS TEXT) AS score
      FROM ledger l JOIN users u ON u.tg_id = l.tg_id
      WHERE l.ts >= ${a} AND l.kind IN ('post', 'inline', 'sender', 'chsender', 'forward') AND u.banned = 0
      GROUP BY l.tg_id ORDER BY SUM(l.amount) DESC, l.tg_id LIMIT ${limit}`);
    return rows.map((r, i) => ({ rank: i + 1, id: Number(r.id), name: displayName(r, hide), photo: r.photo || null, premium: Number(r.premium) === 1, score: String(r.score) }));
  });
}

/** One player's own place (not cached: it is a single count). */
export async function rankOf(tgId, scope, now) {
  const a = scope === 'all' ? 0 : weekStart(weekOf(now));
  const mine = await db.get(sql`SELECT CAST(COALESCE(SUM(amount), 0) AS TEXT) AS s FROM ledger WHERE tg_id = ${tgId} AND ts >= ${a} AND kind IN ('post', 'inline', 'sender', 'chsender', 'forward')`);
  const score = String(mine?.s ?? '0');
  if (BigInt(score) === 0n) return { rank: null, score };
  const ahead = await db.get(sql`SELECT COUNT(*) AS n FROM (SELECT l.tg_id FROM ledger l JOIN users u ON u.tg_id = l.tg_id WHERE l.ts >= ${a} AND l.kind IN ('post', 'inline', 'sender', 'chsender', 'forward') AND u.banned = 0 GROUP BY l.tg_id HAVING SUM(l.amount) > ${Number(score)})`);
  return { rank: Number(ahead?.n ?? 0) + 1, score };
}
