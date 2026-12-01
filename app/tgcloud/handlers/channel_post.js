// Channel posts: an admin's post containing #hatch gets the Hatch button, and a channel egg sent through the bot (the bot is an
// administrator there) is bound to its channel so it can be sized by the subscribers and expire after a day.
import { db } from 'sdk';
import { eq } from 'sdk/db';
import { chats } from '../schema.js';
import { bindDrop } from '../lib/drops.js';
import { adoptPost } from '../lib/posts.js';
import { getSettings } from '../lib/settings.js';
import { BOT_USERNAME } from '../lib/config.js';

export default async function (m) {
  const now = Math.floor(Date.now() / 1000);
  const data = m.reply_markup?.inline_keyboard?.[0]?.[0]?.callback_data;
  if (m.via_bot?.username?.toLowerCase() === BOT_USERNAME.toLowerCase() && typeof data === 'string' && data.startsWith('c:')) {
    return void (await bindDrop({ data, chatId: m.chat.id, messageId: m.message_id, now, S: await getSettings() }));
  }
  const text = `${m.text ?? ''} ${m.caption ?? ''}`.toLowerCase();
  if (!/#hatch\b|#egg\b/.test(text)) return;
  const chat = await db.select().from(chats).where(eq(chats.chatId, m.chat.id)).get();
  if (!chat?.isAdmin) return; // only channels one of our admins connected
  await adoptPost({ chatId: m.chat.id, messageId: m.message_id, username: m.chat.username, now });
}
