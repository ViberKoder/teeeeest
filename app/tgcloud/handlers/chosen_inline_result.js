// The player picked an egg in inline mode (needs inline feedback on in @BotFather: /setinlinefeedback). A rare egg leaves the tray
// right away, so the same golden egg can not be sent twice. Without this update the egg is taken at its first paying tap instead.
import { parseEggData, reserveEgg } from '../lib/eggs.js';
import { getSettings } from '../lib/settings.js';

export default async function (r) {
  if (!r?.result_id?.startsWith('e:')) return;
  const egg = await parseEggData(r.result_id);
  if (!egg || egg.sender !== r.from?.id) return;
  await reserveEgg(egg, Math.floor(Date.now() / 1000), await getSettings(), r.inline_message_id ?? null);
}
