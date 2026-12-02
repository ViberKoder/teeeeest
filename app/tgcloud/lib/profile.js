// The name and avatar a player shows in lists: whatever Telegram reported the last time they opened the Mini App.
import { db } from 'sdk';
import { sql } from 'sdk/db';

/** Stores the Mini App user's display name and photo (only when they changed: one cheap UPDATE with a guard). */
export async function rememberProfile(u) {
  if (!u?.id) return;
  const name = [u.first_name, u.last_name].filter(Boolean).join(' ').slice(0, 64) || null;
  const photo = typeof u.photo_url === 'string' && /^https:\/\/[^\s"'<>]{8,300}$/.test(u.photo_url) ? u.photo_url : null;
  await db.run(sql`UPDATE users SET name = ${name}, photo = ${photo} WHERE tg_id = ${u.id} AND (name IS NOT ${name} OR photo IS NOT ${photo})`);
}

/** How a player is called in a list: @username, the name from Telegram, or "Player 1234". */
export const displayName = (r) => (r.username ? `@${r.username}` : r.name || `Player ${String(r.id ?? r.tg_id ?? '').slice(-4)}`);
