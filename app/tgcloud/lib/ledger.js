// The ledger. Every credit is one row with a unique `ref`, so a retried update can never pay twice. Amounts are jetton units
// (1 EGG = 1e9) and are read back as exact strings. The sum of everything ever promised can never pass MAX_SUPPLY (1 billion eggs).
import { db } from 'sdk';
import { eq, sql } from 'sdk/db';
import { ledger, supply, users } from '../schema.js';
import { EGG, MAX_SUPPLY } from './config.js';

/** Creates the player if needed. Returns true when this call created them (a NEW player: the one who can earn others a reward). */
export async function ensureUser(tgId, now, lang, premium) {
  const row = { tgId, createdAt: now, lang: lang ?? null, premium: premium ? 1 : 0 };
  const made = await db.insert(users).values(row).onConflictDoNothing().returning().run();
  if (lang) await db.run(sql`UPDATE users SET lang = ${String(lang).slice(0, 8).toLowerCase()} WHERE tg_id = ${tgId} AND (lang IS NULL OR lang != ${String(lang).slice(0, 8).toLowerCase()})`);
  if (premium !== undefined) await db.run(sql`UPDATE users SET premium = ${premium ? 1 : 0} WHERE tg_id = ${tgId} AND premium != ${premium ? 1 : 0}`);
  return made.length > 0;
}

/** Exact balance (string) of everything ever promised to a player. */
export async function balanceOf(tgId) {
  const r = await db.get(sql`SELECT CAST(COALESCE(SUM(amount), 0) AS TEXT) AS s FROM ledger WHERE tg_id = ${tgId}`);
  return r?.s ?? '0';
}

/** How much of the 1 billion is already promised (a counter, not a SUM over the ledger). */
export async function issued() {
  const r = await db.get(sql`SELECT CAST(issued AS TEXT) AS s FROM supply WHERE id = 1`);
  return BigInt(r?.s ?? '0');
}

/**
 * Credits `amount` to `tgId` once per `ref`. Returns 'ok' | 'again' (this event was already paid) | 'supply' (the 1 billion is
 * used up) | 'banned'. The supply counter moves in one guarded UPDATE, and the ledger row is removed again if it did not fit.
 */
export async function credit({ tgId, amount, kind, ref, now }) {
  await ensureUser(tgId, now);
  if (amount <= 0n) return 'ok';
  const who = await db.get(sql`SELECT banned AS b, squad AS sq FROM users WHERE tg_id = ${tgId}`);
  if (who?.b) return 'banned';
  await db.insert(supply).values({ id: 1, issued: 0 }).onConflictDoNothing().run();
  // the unique ref decides who paid: only the request whose INSERT really created the row goes on to move the counter
  const put = await db.insert(ledger).values({ tgId, amount: Number(amount), kind, ref, ts: now, squad: Number(who?.sq ?? 0) }).onConflictDoNothing().returning().run();
  if (!put.length) return 'again';
  // amounts travel as text: 1e18 does not fit a JS number exactly once it is summed
  const a = amount.toString();
  const moved = await db.update(supply).set({ issued: sql`issued + CAST(${a} AS INTEGER)` })
    .where(sql`id = 1 AND issued + CAST(${a} AS INTEGER) <= CAST(${MAX_SUPPLY.toString()} AS INTEGER)`).returning().run();
  if (!moved.length) {
    await db.delete(ledger).where(eq(ledger.ref, ref)).run();
    return 'supply';
  }
  return 'ok';
}

export const fmtEgg = (units) => {
  const u = BigInt(units);
  const whole = u / EGG;
  const frac = (u % EGG).toString().padStart(9, '0').replace(/0+$/, '').slice(0, 2);
  return frac ? `${whole}.${frac}` : `${whole}`;
};
