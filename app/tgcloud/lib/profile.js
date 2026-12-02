// The name and avatar a player shows in lists: whatever Telegram reported the last time they opened the Mini App.
import { db } from 'sdk';
import { sql } from 'sdk/db';
import { getSettings } from './settings.js';

/** Stores the Mini App user's display name and photo (only when they changed: one cheap UPDATE with a guard). */
export async function rememberProfile(u) {
  if (!u?.id) return;
  const name = [u.first_name, u.last_name].filter(Boolean).join(' ').slice(0, 64) || null;
  const photo = typeof u.photo_url === 'string' && /^https:\/\/[^\s"'<>]{8,300}$/.test(u.photo_url) ? u.photo_url : null;
  await db.run(sql`UPDATE users SET name = ${name}, photo = ${photo} WHERE tg_id = ${u.id} AND (name IS NOT ${name} OR photo IS NOT ${photo})`);
}

/** A stable alias that does not reveal the Telegram id: "Player #123456". */
export const pseudonym = (id) => `Player #${String((BigInt(id ?? 0) * 2654435761n) % 1000000n).padStart(6, '0')}`;

/** How a player is called in a list others see: @username, the name from Telegram, or "Player 1234" — or only the alias while
 *  the panel hides real names (Awards and limits → Privacy). */
export const displayName = (r, hide = false) => (hide ? pseudonym(r.id ?? r.tg_id) : r.username ? `@${r.username}` : r.name || `Player ${String(r.id ?? r.tg_id ?? '').slice(-4)}`);

/** True while other players' real names and @usernames are hidden everywhere they are shown (the API answers included). */
export const namesHidden = async () => (await getSettings()).hideNames;
