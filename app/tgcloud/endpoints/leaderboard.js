import { ensureUser } from '../lib/ledger.js';
import { leaderboard, rankOf, weekEnd, weekOf } from '../lib/squads.js';
import { wire } from '../lib/wire.js';

/** Players ranked by what they earned by playing: `{ scope: 'week' | 'all' }`. Also tells the caller their own place. */
async function handle(input, ctx) {
  const me = ctx.initData.user.id;
  const now = Math.floor(Date.now() / 1000);
  await ensureUser(me, now, ctx.initData.user.language_code, Boolean(ctx.initData.user.is_premium));
  const scope = input?.scope === 'all' ? 'all' : 'week';
  const [top, mine] = await Promise.all([leaderboard(scope, now, 50), rankOf(me, scope, now)]);
  return { scope, top, me: { id: me, ...mine }, endsAt: scope === 'week' ? weekEnd(weekOf(now)) : null };
}

// maps keyed by kind id cannot cross the Serverless boundary as they are (see lib/wire.js)
export default async (input, ctx) => wire(await handle(input, ctx));
