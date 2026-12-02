// The egg tray and real sends for the app.
//  state   — the tray (dropped eggs are settled here), the time to the next drop, per-kind balances, the eggs waiting in chats and the
//            ones friends hatched;
//  prepare — a real egg message for Telegram.WebApp.shareMessage: the bot saves it as a prepared inline message, the player picks a
//            chat in Telegram's own chooser, and the message is sent from their account "via @bot" with the Hatch button. A rare egg
//            leaves the tray now and flies back if nobody hatches it in time;
//  cancel  — the share was closed without sending: the egg goes straight back to the tray.
import { api, db, EndpointError } from 'sdk';
import { and, desc, eq, sql } from 'sdk/db';
import { eggs } from '../schema.js';
import { eggResult, parseEggData, rareReward, reserveEgg } from '../lib/eggs.js';
import { chances, getKinds, KIND_BY_ID, KIND_ID, KIND_META, kindRow, KINDS } from '../lib/kinds.js';
import { ensureUser, kindBalances } from '../lib/ledger.js';
import { getSettings } from '../lib/settings.js';
import { needsTray, refill, returnEgg, sweepEggs } from '../lib/tray.js';
import { wire } from '../lib/wire.js';
import { namesHidden, pseudonym, rememberProfile } from '../lib/profile.js';

const fail = (m) => { throw new EndpointError(m, { code: m }); };

async function hatchedBy(me, limit = 10) {
  // who hatched my eggs: the sender's ledger rows (EGG and the other kinds) carry the egg key and the tapper's id in their ref
  const rows = await db.all(sql`
    SELECT ref, ts, amount, 1 AS k FROM ledger WHERE tg_id = ${me} AND kind = 'sender'
    UNION ALL SELECT ref, ts, amount, kind AS k FROM kind_ledger WHERE tg_id = ${me} AND event = 'sender'
    ORDER BY ts DESC LIMIT ${limit}`);
  const out = [];
  const hide = await namesHidden();
  for (const r of rows) {
    const who = Number(String(r.ref).split(':').pop());
    const u = await db.get(sql`SELECT username, name, photo FROM users WHERE tg_id = ${who}`);
    out.push({ who, username: hide ? null : u?.username ?? null, name: hide ? pseudonym(who) : u?.name ?? null, photo: u?.photo ?? null, at: Number(r.ts), amount: String(r.amount), kind: KIND_BY_ID[Number(r.k)] ?? 'egg' });
  }
  return out;
}

async function handle(input, ctx) {
  const me = ctx.initData.user.id;
  const now = Math.floor(Date.now() / 1000);
  const S = await getSettings();
  await ensureUser(me, now, ctx.initData.user.language_code, Boolean(ctx.initData.user.is_premium));
  if ((input?.action ?? 'state') === 'state') await rememberProfile(ctx.initData.user);

  switch (input?.action ?? 'state') {
    case 'state': {
      await sweepEggs(now, S, { sender: me });
      const { tray, next, dropped } = await refill(me, now, S);
      const pending = await db.select().from(eggs).where(and(eq(eggs.sender, me), eq(eggs.reserved, 1), eq(eggs.hatched, 0), eq(eggs.returned, 0))).orderBy(desc(eggs.createdAt)).limit(20).all();
      const kinds = await getKinds();
      const pct = chances(kinds);
      return {
        tray, next, dropped, every: S.tray.every, max: S.tray.max, unlimited: S.tray.unlimited, returnAfter: S.tray.returnAfter,
        balances: await kindBalances(me),
        kinds: KINDS.map((k) => ({
          kind: k, id: KIND_ID[k], name: KIND_META[k].name, emoji: kindRow(kinds, k)?.emoji || KIND_META[k].emoji, enabled: Boolean(kindRow(kinds, k)?.enabled),
          odds: Math.round((pct[KIND_ID[k]] ?? 0) * 10) / 10,
          reward: (k === 'egg' ? S.reward.friend : rareReward(kinds, k)[0]).toString(),
          premium: (k === 'egg' ? S.reward.premium : rareReward(kinds, k)[1]).toString(),
          decimals: k === 'cocoon' ? 0 : 9,
        })),
        pending: pending.map((e) => ({ key: e.key, kind: KIND_BY_ID[e.kind] ?? 'egg', at: e.createdAt, backIn: Math.max(0, e.createdAt + S.tray.returnAfter - now) })),
        hatched: await hatchedBy(me),
      };
    }

    case 'prepare': {
      const kind = 'egg'; // every egg goes out plain; the kind is rolled when it hatches
      await refill(me, now, S);
      const { data, result } = await eggResult(me, kind, S);
      const egg = await parseEggData(data);
      if (!(await reserveEgg(egg, now, S))) fail('tray-empty');
      let prepared;
      try {
        prepared = await api.savePreparedInlineMessage({
          user_id: me, result,
          allow_user_chats: true, allow_group_chats: true, allow_bot_chats: false, allow_channel_chats: false,
        });
      } catch (e) {
        // nothing was sent: the egg goes back
        const row = await db.select().from(eggs).where(eq(eggs.key, egg.key)).get();
        if (row) await returnEgg(row);
        fail('prepare-failed');
      }
      return { id: prepared.id, key: egg.key, kind, reserved: false };
    }

    case 'cancel': {
      const row = await db.select().from(eggs).where(eq(eggs.key, String(input.key ?? ''))).get();
      if (!row || row.sender !== me) fail('not-found');
      return { returned: await returnEgg(row) };
    }

    default:
      return fail('unknown-action');
  }
}

// maps keyed by kind id cannot cross the Serverless boundary as they are (see lib/wire.js)
export default async (input, ctx) => wire(await handle(input, ctx));
