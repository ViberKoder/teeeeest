import { db } from 'sdk';
import { eq } from 'sdk/db';
import { users } from '../schema.js';
import { entitlementFor } from '../lib/snapshot.js';
import { isAdminId } from '../lib/settings.js';
import { balanceOf, ensureUser } from '../lib/ledger.js';
import { wire } from '../lib/wire.js';

async function handle(_input, ctx) {
  const id = ctx.initData.user.id;
  await ensureUser(id, Math.floor(Date.now() / 1000));
  const uname = (ctx.initData.user.username ?? '').toLowerCase();
  let u = await db.select().from(users).where(eq(users.tgId, id)).get();
  if (uname && u.username !== uname) await db.update(users).set({ username: uname }).where(eq(users.tgId, id)).run();
  // an address counts only once its signature was verified: an older, unsigned link makes the wallet sign again
  const address = u.verified ? u.address : null;
  const e = address ? await entitlementFor(address, Math.floor(Date.now() / 1000)).catch(() => null) : null;
  return {
    tg_id: id,
    address,
    ledger: await balanceOf(id),
    entitlement: e,
    address_locked: Boolean(u.locked),
    is_admin: await isAdminId(id),
    banned: false,
    sponsored_left: 0,
  };
}

// maps keyed by kind id cannot cross the Serverless boundary as they are (see lib/wire.js)
export default async (input, ctx) => wire(await handle(input, ctx));
