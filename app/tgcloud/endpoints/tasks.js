import { hasPlayed, runTasks } from '../lib/tasks.js';
import { checkCustomTask } from '../lib/customTasks.js';
import { ensureUser } from '../lib/ledger.js';
import { wire } from '../lib/wire.js';

/**
 * The one-time tasks. `{}` lists them (and pays the built-in ones that are newly proven); `{ action: 'check', id: 'ct5', code? }`
 * checks one of the owner's custom tasks (join a channel, open a link, type a code). The platform verifies Telegram's init data.
 */
async function handle(input, ctx) {
  const id = ctx.initData.user.id;
  const now = Math.floor(Date.now() / 1000);
  await ensureUser(id, now, ctx.initData.user.language_code, Boolean(ctx.initData.user.is_premium));
  if (input?.action === 'check') {
    return checkCustomTask({ tgId: id, key: input.id, code: input.code, played: await hasPlayed(id), now });
  }
  return runTasks(id, now);
}

// maps keyed by kind id cannot cross the Serverless boundary as they are (see lib/wire.js)
export default async (input, ctx) => wire(await handle(input, ctx));
