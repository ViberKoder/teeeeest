// The egg tray. Eggs drop in on a timer (one every `tray_every` seconds, up to `tray_max`), and each drop rolls its kind by the
// weights set in Admin → Eggs. Sending a rare egg takes it out of the tray; an egg nobody hatched flies back after `egg_return_after`.
// With `egg_unlimited` the plain egg is always available and a drop that rolls "egg" is just a plain drop (nothing to store).
import { db } from 'sdk';
import { and, eq, gt, lt, sql } from 'sdk/db';
import { eggs, tray, users } from '../schema.js';
import { getKinds, KIND_BY_ID, KIND_ID, KINDS, rollGameKind } from './kinds.js';

/** Eggs of every kind in the tray: { egg, golden, diamond, cocoon }. */
export async function trayOf(tgId) {
  const out = { egg: 0, golden: 0, diamond: 0, cocoon: 0 };
  const rows = await db.select().from(tray).where(eq(tray.tgId, tgId)).all();
  for (const r of rows) if (KIND_BY_ID[r.kind]) out[KIND_BY_ID[r.kind]] = Number(r.n);
  return out;
}

const stored = (t, S) => KINDS.reduce((a, k) => a + (k === 'egg' && S.tray.unlimited ? 0 : t[k]), 0);

export async function give(tgId, kind, n = 1) {
  const k = KIND_ID[kind];
  await db.insert(tray).values({ tgId, kind: k, n }).onConflictDoUpdate({ target: [tray.tgId, tray.kind], set: { n: sql`${tray.n} + ${n}` } }).run();
}

/** Takes one egg of a kind out of the tray. Returns true when there was one. */
export async function take(tgId, kind) {
  const got = await db.update(tray).set({ n: sql`${tray.n} - 1` }).where(and(eq(tray.tgId, tgId), eq(tray.kind, KIND_ID[kind]), gt(tray.n, 0))).returning().run();
  return got.length > 0;
}

/** True when sending this kind needs an egg from the tray. */
export const needsTray = (kind, S) => !(kind === 'egg' && S.tray.unlimited);

/**
 * Settles the drop timer: adds the eggs that dropped since the last visit (random kinds) and returns the tray with the time to the
 * next drop. Concurrent calls are safe: only the call that moves `tray_at` from the value it read adds eggs.
 * @returns {{ tray: object, next: number|null, dropped: string[] }}
 */
/** `rnd` (tests) returns numbers in [0, 1); by default the drops use the platform's CSPRNG. */
export async function refill(tgId, now, S, rnd) {
  const kinds = await getKinds();
  // the tray holds plain eggs only: an egg's kind is rolled when a friend hatches it (lib/eggs.js)
  void kinds; void rnd; void rollGameKind;
  const roll = () => 'egg';
  const u = await db.select({ trayAt: users.trayAt }).from(users).where(eq(users.tgId, tgId)).get();
  if (!u) return { tray: await trayOf(tgId), next: null, dropped: [] };
  const every = S.tray.every;
  const dropped = [];
  if (!u.trayAt) {
    // the first visit: the starting eggs
    const got = await db.update(users).set({ trayAt: now }).where(and(eq(users.tgId, tgId), eq(users.trayAt, 0))).returning().run();
    if (got.length) for (let i = 0; i < S.tray.start; i++) dropped.push(roll());
  } else {
    const due = Math.floor((now - u.trayAt) / every);
    if (due > 0) {
      const room = Math.max(0, S.tray.max - stored(await trayOf(tgId), S));
      const add = Math.min(due, room);
      // a full tray does not save drops for later: the timer restarts from now
      const nextAt = add < due ? now : u.trayAt + due * every;
      const got = await db.update(users).set({ trayAt: nextAt }).where(and(eq(users.tgId, tgId), eq(users.trayAt, u.trayAt))).returning().run();
      if (got.length) for (let i = 0; i < add; i++) dropped.push(roll());
    }
  }
  for (const k of dropped) if (needsTray(k, S)) await give(tgId, k);
  const t = await trayOf(tgId);
  const row = await db.select({ trayAt: users.trayAt }).from(users).where(eq(users.tgId, tgId)).get();
  const full = stored(t, S) >= S.tray.max;
  return { tray: t, next: full ? null : Math.max(0, row.trayAt + every - now), dropped };
}

/**
 * Sends unhatched eggs whose time is up back to their sender's tray (only eggs that were taken out of it).
 * `sender` limits the sweep to one player's eggs (cheap, used when they open the app).
 */
export async function sweepEggs(now, S, { sender, limit = 20 } = {}) {
  const old = now - S.tray.returnAfter;
  const where = sender
    ? and(eq(eggs.sender, sender), eq(eggs.reserved, 1), eq(eggs.hatched, 0), eq(eggs.returned, 0), lt(eggs.createdAt, old))
    : and(eq(eggs.reserved, 1), eq(eggs.hatched, 0), eq(eggs.returned, 0), lt(eggs.createdAt, old));
  const rows = await db.select().from(eggs).where(where).limit(limit).all();
  let n = 0;
  for (const e of rows) n += (await returnEgg(e)) ? 1 : 0;
  return n;
}

/** Puts one reserved, unhatched egg back into its sender's tray (once). */
export async function returnEgg(e) {
  const got = await db.update(eggs).set({ returned: 1 }).where(and(eq(eggs.key, e.key), eq(eggs.hatched, 0), eq(eggs.returned, 0), eq(eggs.reserved, 1))).returning().run();
  if (!got.length) return false;
  await give(e.sender, KIND_BY_ID[e.kind] ?? 'egg');
  return true;
}
