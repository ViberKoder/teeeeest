// Inline mode: type "@<bot>" in any chat to send an egg to a friend, or in a channel to send a channel egg for all its subscribers.
// In a chat the player picks WHICH egg: the plain one and every rare kind they hold in their tray. "@<bot> golden" (the app's
// fallback when it can not share a prepared message) shows just that kind.
import { api } from 'sdk';
import { newDropData, dropKeyboard } from '../lib/drops.js';
import { describeKind, eggResult } from '../lib/eggs.js';
import { getKinds, KIND_META, kindRow, KINDS } from '../lib/kinds.js';
import { ensureUser } from '../lib/ledger.js';
import { getSettings } from '../lib/settings.js';
import { needsTray, refill } from '../lib/tray.js';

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
    const { tray } = await refill(iq.from.id, now, S);
    const kinds = await getKinds();
    const want = String(iq.query ?? '').trim().toLowerCase();
    for (const kind of KINDS) {
      if (want && KINDS.includes(want) && want !== kind) continue;
      const have = tray[kind];
      if (needsTray(kind, S) && have <= 0) continue;
      if (!kindRow(kinds, kind)?.enabled) continue;
      // the result id is the egg's own data: a chosen_inline_result update (if enabled in @BotFather) takes it out of the tray at once
      const { result } = await eggResult(iq.from.id, kind, S);
      results.push({ ...result, title: `${kindRow(kinds, kind)?.emoji || KIND_META[kind].emoji} ${kind === 'egg' ? 'Send an egg' : `Send ${KIND_META[kind].one}`}`, description: describeKind(kind, S, have, kinds) });
    }
    if (!results.length) {
      return api.answerInlineQuery({
        inline_query_id: iq.id, results: [], cache_time: 0, is_personal: true,
        button: { text: 'Your tray is empty — open Egg', start_parameter: 'tray' },
      });
    }
  }
  await api.answerInlineQuery({ inline_query_id: iq.id, results, cache_time: 0, is_personal: true });
}
