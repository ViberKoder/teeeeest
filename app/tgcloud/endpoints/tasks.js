import { runTasks } from '../lib/tasks.js';
import { ensureUser } from '../lib/ledger.js';

/** The small tasks (first claim, first transfer to a friend). The platform verifies Telegram's init data. */
export default async function (_input, ctx) {
  const id = ctx.initData.user.id;
  const now = Math.floor(Date.now() / 1000);
  await ensureUser(id, now);
  return runTasks(id, now);
}
