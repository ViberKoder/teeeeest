import { NETWORK, BOT_USERNAME } from '../lib/config.js';
import { getSettings } from '../lib/settings.js';
import { wire } from '../lib/wire.js';
import { db } from 'sdk';
import { sql } from 'sdk/db';

// Public: which token contract is active (the wallet and the explorer read it at start, so switching the token needs no rebuild).
async function handle() {
  const sft = await db.get(sql`SELECT value AS v FROM settings WHERE key = 'multi_minter'`).catch(() => null);
  return { minter: (await getSettings()).minter, sftMinter: sft?.v || null, network: NETWORK, bot: BOT_USERNAME };
}

// maps keyed by kind id cannot cross the Serverless boundary as they are (see lib/wire.js)
export default async (input, ctx) => wire(await handle(input, ctx));
