// Inline mode: type "@<bot>" in any chat to send an egg to a friend, or in a channel to send a channel egg for all its subscribers.
import { api } from 'sdk';
import { newDropData, dropKeyboard } from '../lib/drops.js';
import { eggKeyboard, newEggData } from '../lib/eggs.js';
import { ensureUser, fmtEgg } from '../lib/ledger.js';
import { getSettings } from '../lib/settings.js';

export default async function (iq) {
  const S = await getSettings();
  await ensureUser(iq.from.id, Math.floor(Date.now() / 1000), iq.from.language_code, Boolean(iq.from.is_premium));
  const results = [];
  if (iq.chat_type === 'channel') {
    results.push({
      type: 'article', id: `c${Date.now()}`, title: '🥚 Egg for the whole channel',
      description: 'Every NEW player who taps it gets an egg, for 24 hours — one activation per subscriber',
      input_message_content: { message_text: '🥚' },
      reply_markup: dropKeyboard(await newDropData(iq.from.id)),
    });
  } else {
    results.push({
      type: 'article', id: `e${Date.now()}`, title: '🥚 Send an egg',
      description: `A friend new to Egg hatches it: you both get +${fmtEgg(S.reward.friend)} EGG (+${fmtEgg(S.reward.premium)} with Premium)`,
      input_message_content: { message_text: '🥚' },
      reply_markup: eggKeyboard(await newEggData(iq.from.id)),
    });
  }
  await api.answerInlineQuery({ inline_query_id: iq.id, results, cache_time: 0, is_personal: true });
}
