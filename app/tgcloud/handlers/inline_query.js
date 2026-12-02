// Inline mode: type "@<bot>" in any chat to send an egg to a friend, or in a channel to send a channel egg for all its subscribers.
// In a chat it is always one plain 🥚; whether it hatches as an egg, golden, diamond or Cocoon is rolled at the Hatch tap.
import { api } from 'sdk';
import { newDropData, dropKeyboard } from '../lib/drops.js';
import { describeKind, eggResult } from '../lib/eggs.js';
import { getKinds } from '../lib/kinds.js';
import { ensureUser } from '../lib/ledger.js';
import { getSettings } from '../lib/settings.js';
import { refill } from '../lib/tray.js';

export default async function (iq) {
  const S = await getSettings();
  const now = Math.floor(Date.now() / 1000);
  await ensureUser(iq.from.id, now, iq.from.language_code, Boolean(iq.from.is_premium));
  const results = [];
  if (iq.chat_type === 'channel') {
    results.push({
      type: 'article', id: `c${Date.now()}`, title: '🥚 Egg for the whole channel',
      description: 'Every NEW player who taps it gets an egg, for 24 hours — one activation per subscriber',
      input_message_content: { message_text: '🥚' },
      reply_markup: dropKeyboard(await newDropData(iq.from.id)),
    });
  } else {
    // one plain 🥚: free for newcomers, and its kind is rolled when it hatches
    const { tray } = await refill(iq.from.id, now, S);
    const { result } = await eggResult(iq.from.id, 'egg', S);
    results.push({ ...result, title: '🥚 Send an egg', description: describeKind('egg', S, tray.egg, await getKinds()) });
  }
  await api.answerInlineQuery({ inline_query_id: iq.id, results, cache_time: 0, is_personal: true });
}
