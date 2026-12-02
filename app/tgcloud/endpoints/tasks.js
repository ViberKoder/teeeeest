import { runTasks } from '../lib/tasks.js';
import { ensureUser } from '../lib/ledger.js';

/** The small tasks (first claim, first transfer to a friend). The platform verifies Telegram's init data. */
export default async function (_input, ctx) {
  const id = ctx.initData.user.id;
  const now = Math.floor(Date.now() / 1000);
  await ensureUser(id, now, ctx.initData.user.language_code, Boolean(ctx.initData.user.is_premium));
  return runTasks(id, now);
}
