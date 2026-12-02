// Private chat commands: /start (with send- links), /send, /balance, and for admins /post and /stats. In groups: forwards of the Egg post pay.
import { api, db } from 'sdk';
import { eq, sql } from 'sdk/db';
import { chats } from '../schema.js';
import { getSettings } from '../lib/settings.js';
import { POST_FORWARD_MIN_MEMBERS } from '../lib/config.js';
import { APP_URL, BOT_USERNAME } from '../lib/config.js';
import { balanceOf, credit, ensureUser, fmtEgg } from '../lib/ledger.js';
import { findPost, publishPost } from '../lib/posts.js';
import { computeStats } from '../lib/stats.js';
import { esc, isAdmin } from '../lib/telegram.js';

// one interface: the wallet lives inside the game (Send / Receive sheets); `w=` tells the game which sheet to open
const openWallet = (text = 'Open wallet', query = '') => ({ inline_keyboard: [[{ text, web_app: { url: `${APP_URL}game/index.html${query ? query + '&w=send' : '?w=recv'}` } }]] });
// the game is the main screen; the wallet (keys, claims, transfers) is one tap away inside it
const openGame = (text = '🥚 Play Egg', query = '') => ({ inline_keyboard: [[{ text, web_app: { url: `${APP_URL}game/index.html${query}` } }], [{ text: 'Wallet', web_app: { url: `${APP_URL}game/index.html?w=recv` } }]] });
const say = (chat_id, text, reply_markup) => api.sendMessage({ chat_id, text, parse_mode: 'HTML', reply_markup, link_preview_options: { is_disabled: true } });
const USER = /^@?([A-Za-z][A-Za-z0-9_]{4,31})$/;

async function sendLink(chatId, private_, who, amount) {
  const q = `?send=${encodeURIComponent('@' + who)}${amount ? `&amount=${encodeURIComponent(amount)}` : ''}`;
  const label = `Send ${amount ? `${amount} ` : ''}EGG to @${who}`;
  // web_app buttons work only in private chats; elsewhere a link brings the user to the bot first
  const markup = private_
    ? openWallet(label, q)
    : { inline_keyboard: [[{ text: label, url: `https://t.me/${BOT_USERNAME}?start=send-${who}-${(amount || '').replace('.', 'p')}` }]] };
  return say(chatId, `Confirm in your wallet — it is signed by your own key.`, markup);
}

export default async function (m) {
  if (!m.from || !m.chat) return;
  const text = (m.text ?? '').trim();
  const now = Math.floor(Date.now() / 1000);
  const private_ = m.chat.type === 'private';
  const [cmd0, ...args] = text.split(/\s+/);
  const cmd = cmd0.replace(new RegExp(`@${BOT_USERNAME}$`, 'i'), '').toLowerCase();

  if (cmd === '/send') {
    const who = USER.exec(args[0] ?? '')?.[1];
    const amount = /^\d+(\.\d{1,9})?$/.test(args[1] ?? '') ? args[1] : '';
    if (!who) return say(m.chat.id, 'Usage: <code>/send @username 10</code> — they don’t need to have opened the wallet yet.');
    return sendLink(m.chat.id, private_, who, amount);
  }
  // A forward of the Egg post into a group where the bot is: one egg per player per group per day, only for groups with real people.
  // (A forward is the original post's own spread: it brings its views and the Hatch button's link with it.)
  const fo = m.forward_origin;
  if (!private_ && fo?.type === 'channel' && fo.chat && fo.message_id && (await findPost(fo.chat.id, fo.message_id))) {
    const members = await api.getChatMemberCount({ chat_id: m.chat.id }).catch(() => 0);
    if (members >= POST_FORWARD_MIN_MEMBERS) {
      await ensureUser(m.from.id, now, m.from.language_code, Boolean(m.from.is_premium));
      const S = await getSettings();
      const day = Math.floor(now / 86400);
      await credit({ tgId: m.from.id, amount: S.reward.forward, kind: 'forward', ref: `fwd:${m.from.id}:${m.chat.id}:${day}`, now });
    }
    return;
  }
  if (!private_) return;
  await ensureUser(m.from.id, now, m.from.language_code, Boolean(m.from.is_premium));

  if (cmd === '/start') {
    const p = args[0] ?? '';
    if (p.startsWith('send-')) {
      const [, who, raw] = p.split('-');
      const amount = (raw ?? '').replace('p', '.');
      if (USER.test(who ?? '')) return sendLink(m.chat.id, true, who, /^\d+(\.\d+)?$/.test(amount) ? amount : '');
    }
    // a squad invitation that arrived as a bot link: the button opens the app, which asks to confirm joining
    const sq = /^squad_(\d{1,9})$/.exec(p)?.[1];
    if (sq) {
      const row = await db.get(sql`SELECT name FROM squads WHERE id = ${Number(sq)}`);
      if (row) return say(m.chat.id, `You are invited to the squad <b>${esc(row.name)}</b>. Hatch together: the best squads of the week win EGG.`, openGame('Open squad', `?squad=${Number(sq)}`));
    }
    return say(
      m.chat.id,
      '<b>Hatch eggs. Earn EGG.</b>\n\n• Tap <b>Hatch</b> under the Egg post once a day: +1 EGG\n• Send an egg to a friend: type <code>@' + BOT_USERNAME + '</code> in a chat. Tapping <b>Hatch</b> reveals what is inside: a plain egg, <b>golden</b> 🌟, <b>diamond</b> 💎 or <b>Cocoon</b> 🪺 — you both get it (+3 EGG with Premium). Rare eggs pay their own tokens\n• Friends new to Egg are free. A friend already in Egg uses one egg from your tray, which refills every few hours\n• Send an egg into a <b>channel</b>: every new player gets one for 24 hours\n• Forward the Egg post to your chats and channels\n• Join or create a <b>squad</b> in the app: the best squads of the week win EGG\n• <code>/send @username 10</code> — send EGG, even to someone who never opened the wallet\n\nYour EGG live in a wallet only you hold the key to. 1 000 000 000 eggs exist, no more.',
      openGame(),
    );
  }
  if (cmd === '/balance' || cmd === '/me') {
    return say(m.chat.id, `You have earned <b>${fmtEgg(await balanceOf(m.from.id))} EGG</b>.\nSend a friend an egg: type @${BOT_USERNAME} in any chat.`, openGame());
  }

  // ---- admins ----
  // an admin sends custom (animated) emoji: the bot answers with their ids, for the egg kinds in the panel
  const emojiIds = (m.entities ?? []).filter((e) => e.type === 'custom_emoji').map((e) => e.custom_emoji_id);
  if (m.sticker?.custom_emoji_id) emojiIds.push(m.sticker.custom_emoji_id);
  if (emojiIds.length && (await isAdmin(m.from.id))) {
    // every received id is also kept (in arrival order) so the kinds can be filled in without copying them by hand
    const at = Math.floor(Date.now() / 1000);
    const prev = (await db.get(sql`SELECT value AS v FROM settings WHERE key = 'emoji_inbox'`))?.v;
    const inbox = [...(prev ? JSON.parse(prev) : []), ...[...new Set(emojiIds)].map((id) => ({ id, at, from: m.from.id }))].slice(-40);
    await db.run(sql`INSERT INTO settings (key, value, updated_at) VALUES ('emoji_inbox', ${JSON.stringify(inbox)}, ${at}) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`);
    const lines = [...new Set(emojiIds)].map((id) => `<tg-emoji emoji-id="${id}">🥚</tg-emoji> <code>${id}</code>`);
    return say(m.chat.id, `Custom emoji ids (paste into Admin → Eggs):\n${lines.join('\n')}`);
  }
  if (cmd === '/admin' && (await isAdmin(m.from.id))) return say(m.chat.id, 'Admin panel — token, game settings, posts, players. Every action is logged.', { inline_keyboard: [[{ text: 'Open admin panel', web_app: { url: `${APP_URL}admin/` } }]] });
  if (cmd === '/post' && (await isAdmin(m.from.id))) {
    let caption = text.slice(cmd0.length).trim();
    let target = null;
    const first = USER.exec(args[0] ?? '');
    const all = await db.select().from(chats).where(eq(chats.isAdmin, 1)).all();
    if (first && args[0].startsWith('@')) {
      target = all.find((c) => (c.username ?? '').toLowerCase() === first[1].toLowerCase());
      if (!target) return say(m.chat.id, `@${esc(first[1])} is not connected. Make me an administrator there first (with "Post messages").`);
      caption = caption.slice(args[0].length).trim();
    } else if (all.length === 1) target = all[0];
    if (!target) {
      if (!all.length) return say(m.chat.id, 'Add me to your channel as an administrator (with "Post messages"), then send /post again.');
      return say(m.chat.id, 'Where should I post?', { inline_keyboard: all.map((c) => [{ text: c.title ?? String(c.chatId), callback_data: `pp:${c.chatId}` }]) });
    }
    const sent = await publishPost({ chatId: target.chatId, username: target.username, caption: caption || null, by: m.from.id, now });
    const link = target.username ? `https://t.me/${target.username}/${sent.message_id}` : '';
    return say(m.chat.id, `Posted ✅ ${link}`);
  }
  if (cmd === '/stats' && (await isAdmin(m.from.id))) {
    const s = await computeStats(now);
    return say(m.chat.id, `<b>Stats</b>\nPlayers: ${s.users} (wallets: ${s.wallets})\nEGG promised: ${fmtEgg(s.promised)}\nToday: ${fmtEgg(s.today)} EGG, ${s.newUsersToday} new players\nPosts: ${s.posts}, views: ${s.views}, hatches: ${s.postHatches}\nEggs sent in chats: ${s.eggs}\nNewest root: #${s.root?.seq ?? '—'}`);
  }
  return say(m.chat.id, 'Commands: /start, /balance, <code>/send @username 10</code>' + ((await isAdmin(m.from.id)) ? ', /post [@channel] [text], /stats, /admin' : ''), openWallet());
}
