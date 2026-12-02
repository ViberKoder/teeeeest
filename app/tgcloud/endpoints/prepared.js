import { db } from 'sdk';
import { eq } from 'sdk/db';
import { prepared, users } from '../schema.js';
import { wire } from '../lib/wire.js';

// Has someone sent me something before I ever opened the wallet? Then a wallet is waiting for me.
async function handle(_input, ctx) {
  const u = ctx.initData.user;
  const username = (u.username ?? '').toLowerCase();
  if (!username) return { address: null };
  const me = await db.select().from(users).where(eq(users.tgId, u.id)).get();
  if (me?.verified && me.address) return { address: null };
  const row = await db.select().from(prepared).where(eq(prepared.username, username)).get();
  return { address: row && (!row.adoptedBy || row.adoptedBy === u.id) ? row.address : null };
}

// maps keyed by kind id cannot cross the Serverless boundary as they are (see lib/wire.js)
export default async (input, ctx) => wire(await handle(input, ctx));
