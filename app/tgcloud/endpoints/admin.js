import { api, db, EndpointError } from 'sdk';
import { desc, eq, sql } from 'sdk/db';
import { admins, adminLog, chats, ledger, posts, roots, users } from '../schema.js';
import { BOT_USERNAME, NETWORK, ADMINS, VAULT } from '../lib/config.js';
import { balanceOf as tonBalance, limitsOf, publisherKeyOf } from '../lib/chain.js';
import { hex } from '../lib/bytes.js';
import { fromHex } from '../lib/bytes.js';
import { publicKeyOf as pubOf } from '../lib/ed25519.js';
import { maybeBeacon } from '../lib/beacon.js';
import { publishPost } from '../lib/posts.js';
import { PUBLISHER_SEED } from '../lib/publisherkey.js';
import { SPEC, getSettings, isAdminId, logAdmin, setSetting, validate } from '../lib/settings.js';
import { currentRoot } from '../lib/snapshot.js';
import { computeStats } from '../lib/stats.js';
import { balanceOf, creditKind, issued, kindBalances, kindIssued, toKindUnits } from '../lib/ledger.js';
import { KIND_BY_ID, KINDS } from '../lib/kinds.js';
import { give, trayOf } from '../lib/tray.js';
import { chances, getKinds, saveKinds } from '../lib/kinds.js';
import { completions, listCustom, saveTask } from '../lib/customTasks.js';
import { TASKS } from '../lib/tasks.js';
import { AUDIENCES, audienceSize, createBroadcast, listBroadcasts, message as broadcastMessage, pauseBroadcast, stepBroadcast, validateBroadcast } from '../lib/broadcast.js';
import { daily, langs } from '../lib/stats.js';
import { leaderboard, LINK as SQUAD_LINK, NAME as SQUAD_NAME, squadBoard, weekOf, forgetBoards } from '../lib/squads.js';
import { verify as edVerify } from '../lib/ed25519.js';
import { Builder } from '../lib/cell.js';
import { customTasks, squads } from '../schema.js';
import { MAX_SUPPLY } from '../lib/config.js';
import { wire } from '../lib/wire.js';

const RAW = /^0:[0-9a-f]{64}$/;
const HEX = (n) => new RegExp(`^[0-9a-f]{${n}}$`);
const one = async (q) => (await db.get(q)) ?? {};
const settingOf = async (key) => (await db.get(sql`SELECT value AS v FROM settings WHERE key = ${key}`))?.v ?? '';

/** The SFT-Jetton (multi-jetton) the panel manages, and the hot-key certificate the owner signed for it with the cold key. */
async function multiState() {
  const cert = await settingOf('multi_cert');
  return { minter: await settingOf('multi_minter'), cert: cert ? JSON.parse(cert) : null };
}

/** hash(signerKey u256, validUntil u32, minter) — exactly what multi-jetton/contracts/claim.tolk checks. */
async function certHash(signerKey, validUntil, minter) {
  return new Builder().bytes(fromHex(signerKey)).uint(validUntil, 32).address(minter).build().hash();
}

/** The admin panel's single endpoint. The platform verifies Telegram's init data, so `ctx.initData.user.id` can not be forged. */
async function handle(input, ctx) {
  const me = ctx.initData.user.id;
  if (!(await isAdminId(me))) throw new EndpointError('forbidden', { code: 'forbidden' });
  const now = Math.floor(Date.now() / 1000);
  const log = (action, detail) => logAdmin(me, action, detail, now);
  const fail = (m) => { throw new EndpointError(m, { code: m }); };
  // the team and the active token are root-admin decisions: a delegated admin can run the game, not hand out the keys
  const needRoot = () => { if (!ADMINS.includes(me)) fail('root-only'); };
  const owner = ADMINS.includes(me);

  switch (input?.action) {
    case 'overview': {
      const S = await getSettings();
      const stats = await computeStats(now);
      const banned = Number((await one(sql`SELECT COUNT(*) AS n FROM users WHERE banned = 1`)).n ?? 0);
      let health = { chain: false, vault: 0 };
      try { await limitsOf(S.minter); health.chain = true; health.vault = String(await tonBalance(VAULT)); } catch { /* shown as red */ }
      const rootRows = await db.select().from(roots).orderBy(desc(roots.seq)).limit(6).all();
      return {
        me, owner, network: NETWORK, bot: BOT_USERNAME, minter: S.minter, vault: VAULT, health, multi: await multiState(),
        ...(await getKinds().then((ks) => ({ kindIds: ks.map((k) => k.id), kindNames: Object.fromEntries(ks.map((k) => [k.id, k.name])) }))),
        publisherKey: hex(await pubOf(fromHex(PUBLISHER_SEED))),
        stats, banned,
        roots: rootRows.map((r) => ({ seq: r.seq, total: r.total, treeRoot: r.treeRoot, at: r.createdAt })),
        settings: { values: S.raw, spec: SPEC },
        kinds: { issued: await kindIssued(), caps: { 1: '1000000000000000000', 2: S.kindCap.golden.toString(), 3: S.kindCap.diamond.toString(), 4: S.kindCap.cocoon.toString() } },
        team: [...ADMINS.map((id) => ({ id, root: true })), ...(await db.select().from(admins).all()).map((a) => ({ id: a.tgId, root: false, by: a.addedBy, at: a.at }))],
        chats: await db.select().from(chats).all(),
        posts: (await db.select().from(posts).orderBy(desc(posts.id)).limit(20).all()).map((p) => ({ id: p.id, chatId: p.chatId, username: p.username, messageId: p.messageId, hatches: p.hatches, views: p.views, reactions: p.reactions, active: p.active, at: p.createdAt })),
        log: (await db.select().from(adminLog).orderBy(desc(adminLog.id)).limit(40).all()).map((l) => ({ who: l.tgId, action: l.action, detail: l.detail, at: l.ts })),
      };
    }

    case 'settings.set': {
      // validate everything first: a bad value must not leave the others half applied
      const clean = [];
      for (const [k, v] of Object.entries(input.values ?? {})) {
        try { clean.push([k, validate(k, v)]); } catch (e) { fail(String(e.message)); }
      }
      for (const [k, v] of clean) await setSetting(k, v, now);
      if (clean.length) await log('settings', clean.map(([k, v]) => `${k}=${v}`).join(' '));
      return { ok: true };
    }

    case 'token.setActive': {
      needRoot();
      const minter = String(input.minter ?? '');
      if (!RAW.test(minter)) fail('bad-address');
      // the bot signs roots with ONE key: only a contract that trusts exactly that key can be served
      let onChainKey;
      try { await limitsOf(minter); onChainKey = await publisherKeyOf(minter); } catch { fail('not-a-token'); }
      if (onChainKey !== hex(await pubOf(fromHex(PUBLISHER_SEED)))) fail('key-mismatch');
      await setSetting('minter', minter, now);
      await log('token.setActive', minter);
      return { ok: true };
    }

    case 'chat.set': {
      await db.update(chats).set({ isAdmin: input.approved ? 1 : 0 }).where(eq(chats.chatId, Number(input.chatId))).run();
      await log('chat.set', `${input.chatId} ${input.approved ? 'approved' : 'removed'}`);
      return { ok: true };
    }

    case 'post.publish': {
      const chat = await db.select().from(chats).where(eq(chats.chatId, Number(input.chatId))).get();
      if (!chat?.isAdmin) fail('unknown-chat');
      const caption = String(input.caption ?? '').slice(0, 900);
      const m = await publishPost({ chatId: chat.chatId, username: chat.username, caption: caption || null, by: me, now });
      await log('post.publish', `${chat.title ?? chat.chatId} #${m.message_id}`);
      return { ok: true, messageId: m.message_id, link: chat.username ? `https://t.me/${chat.username}/${m.message_id}` : null };
    }

    case 'post.close': {
      await db.update(posts).set({ active: input.active ? 1 : 0 }).where(eq(posts.id, Number(input.id))).run();
      await log('post.close', `${input.id} ${input.active ? 'reopened' : 'closed'}`);
      return { ok: true };
    }

    case 'user.find': {
      const q = String(input.q ?? '').trim();
      let u = null;
      if (/^\d{1,15}$/.test(q)) u = await db.select().from(users).where(eq(users.tgId, Number(q))).get();
      else if (RAW.test(q)) u = await db.select().from(users).where(eq(users.address, q)).get();
      else if (/^@?[A-Za-z][A-Za-z0-9_]{4,31}$/.test(q)) u = await db.select().from(users).where(eq(users.username, q.replace(/^@/, '').toLowerCase())).get();
      if (!u) return { found: false };
      const recent = await db.all(sql`SELECT kind, amount, ts FROM ledger WHERE tg_id = ${u.tgId} ORDER BY id DESC LIMIT 15`);
      return {
        found: true, tgId: u.tgId, username: u.username, address: u.address, verified: u.verified, locked: u.locked, banned: u.banned, referrer: u.referrer, createdAt: u.createdAt,
        ledger: await balanceOf(u.tgId), balances: await kindBalances(u.tgId), tray: await trayOf(u.tgId), recent: recent.map((r) => ({ kind: r.kind, amount: String(r.amount), at: Number(r.ts) })),
      };
    }

    case 'user.grant': {
      // hand a player tokens of any kind by hand (a prize, a correction). Counted in the same supply caps; logged.
      const id = Number(input.tgId);
      const kind = Number(input.kind ?? 1);
      if (!Number.isSafeInteger(id) || id <= 0 || !KIND_BY_ID[kind]) fail('bad-input');
      const v = String(input.amount ?? '');
      if (!/^\d{1,12}(\.\d{1,9})?$/.test(v)) fail('bad-amount');
      const amount = toKindUnits(v, kind);
      if (amount <= 0n) fail('bad-amount');
      const S = await getSettings();
      const r = await creditKind({ tgId: id, kind, amount, event: 'admin', ref: `admin:${me}:${now}:${id}:${kind}:${Math.random().toString(36).slice(2, 8)}`, now, cap: kind === 1 ? 0n : S.kindCap[KIND_BY_ID[kind]] });
      if (r !== 'ok') fail(r);
      await log('user.grant', `${id} +${v} ${KIND_BY_ID[kind]} ${String(input.note ?? '').slice(0, 80)}`);
      return { ok: true };
    }
    case 'user.tray': {
      const id = Number(input.tgId);
      const kind = String(input.kind ?? '');
      const n = Number(input.n ?? 1);
      if (!Number.isSafeInteger(id) || id <= 0 || !KINDS.includes(kind) || !Number.isInteger(n) || n < 1 || n > 50) fail('bad-input');
      await give(id, kind, n);
      await log('user.tray', `${id} +${n} ${kind}`);
      return { ok: true };
    }

    case 'user.ban': {
      const id = Number(input.tgId);
      if (await isAdminId(id)) fail('is-admin');
      await db.update(users).set({ banned: input.banned ? 1 : 0 }).where(eq(users.tgId, id)).run();
      await log('user.ban', `${id} ${input.banned ? 'banned' : 'unbanned'}`);
      return { ok: true };
    }

    case 'team.add': {
      needRoot();
      const id = Number(input.tgId);
      if (!Number.isSafeInteger(id) || id <= 0) fail('bad-id');
      await db.insert(admins).values({ tgId: id, addedBy: me, at: now }).onConflictDoNothing().run();
      await log('team.add', String(id));
      return { ok: true };
    }
    case 'team.remove': {
      needRoot();
      const id = Number(input.tgId);
      if (ADMINS.includes(id)) fail('root-admin');
      await db.delete(admins).where(eq(admins.tgId, id)).run();
      await log('team.remove', String(id));
      return { ok: true };
    }

    case 'ops.root': {
      const r = await currentRoot(now + 10);
      await log('ops.root', r ? `#${r.seq}` : 'none');
      return { seq: r?.seq ?? null, total: r?.total ?? null };
    }
    case 'ops.beacon': {
      const r = await maybeBeacon(now);
      await log('ops.beacon', r);
      return { result: r };
    }
    case 'ops.notify': {
      // a message to the admin who asked (a way to test that the bot can reach them)
      await api.sendMessage({ chat_id: me, text: 'Admin panel: the bot can reach you.' });
      return { ok: true };
    }


    // ================================================================ the owner's panel (root admins only)

    // ---- SFT-Jetton: which minter the panel manages, and the hot-key certificate (signed offline by the cold key)
    case 'multi.set': {
      needRoot();
      const minter = String(input.minter ?? '');
      if (minter && !RAW.test(minter)) fail('bad-address');
      await setSetting('multi_minter', minter, now);
      await log('multi.set', minter || 'cleared');
      return { ok: true };
    }
    case 'cert.set': {
      needRoot();
      const c = input.cert ?? {};
      const { minter } = await multiState();
      if (!minter) fail('no-minter');
      const signerKey = String(c.signerKey ?? '').toLowerCase(), signature = String(c.signature ?? '').toLowerCase(), certKey = String(input.certKey ?? '').toLowerCase();
      const validUntil = Number(c.validUntil);
      if (!HEX(64).test(signerKey) || !HEX(128).test(signature) || !HEX(64).test(certKey) || !Number.isSafeInteger(validUntil)) fail('bad-cert');
      if (validUntil <= now) fail('cert-expired');
      // the certificate must verify against the cold key the panel read from the minter: a bad one would make every claim fail
      if (!(await edVerify(await certHash(signerKey, validUntil, minter), fromHex(signature), fromHex(certKey)))) fail('bad-signature');
      await setSetting('multi_cert', JSON.stringify({ signerKey, validUntil, signature, certKey, at: now }), now);
      await log('cert.set', `${signerKey.slice(0, 12)}… until ${validUntil}`);
      return { ok: true, botKey: signerKey === hex(await pubOf(fromHex(PUBLISHER_SEED))) };
    }

    // ---- kinds of eggs and how often each drops
    case 'kinds.get': {
      needRoot();
      const kinds = await getKinds();
      return { kinds, chances: chances(kinds) };
    }
    case 'kinds.save': {
      needRoot();
      let kinds;
      try { kinds = await saveKinds(Array.isArray(input.kinds) ? input.kinds : [], now); } catch (e) { fail(String(e.message)); }
      await log('kinds.save', kinds.map((k) => `${k.slug}:${k.enabled ? k.weight : 'off'}`).join(' '));
      return { kinds, chances: chances(kinds) };
    }
    case 'emoji.lookup': {
      needRoot();
      const ids = (Array.isArray(input.ids) ? input.ids : []).map(String).filter((x) => /^\d{5,25}$/.test(x)).slice(0, 50);
      if (!ids.length) return { stickers: [] };
      const st = await api.getCustomEmojiStickers({ custom_emoji_ids: ids }).catch(() => []);
      return { stickers: (st ?? []).map((x) => ({ id: x.custom_emoji_id, emoji: x.emoji, animated: Boolean(x.is_animated || x.is_video), set: x.set_name ?? null })) };
    }

    // ---- tasks: the built-in ones (rewards are settings) and the owner's own
    case 'tasks.get': {
      needRoot();
      const S = await getSettings();
      const doneRows = await db.all(sql`SELECT substr(ref, 6, instr(substr(ref, 6), ':') - 1) AS t, COUNT(*) AS n FROM ledger WHERE kind = 'task' AND ref NOT LIKE 'task:ct%' GROUP BY t`);
      const doneBuiltin = Object.fromEntries(doneRows.map((r) => [String(r.t), Number(r.n)]));
      const counts = await completions();
      return {
        builtin: Object.entries(TASKS).map(([id, t]) => ({ id, title: t.title, hint: t.hint, chain: Boolean(t.chain), setting: `reward_task_${id}`, reward: S.tasks[id].toString(), done: doneBuiltin[id] ?? 0 })),
        custom: (await listCustom(false)).map((t) => ({ ...t, done: counts[String(t.id)] ?? 0 })),
      };
    }
    case 'task.save': {
      needRoot();
      let row;
      try { row = await saveTask(input.task ?? {}, now); } catch (e) { fail(String(e.message)); }
      await log('task.save', `#${row.id} ${row.type} ${row.title}`);
      return { ok: true, id: row.id };
    }
    case 'task.toggle': {
      needRoot();
      await db.update(customTasks).set({ active: input.active ? 1 : 0 }).where(eq(customTasks.id, Number(input.id))).run();
      await log('task.toggle', `#${input.id} ${input.active ? 'on' : 'off'}`);
      return { ok: true };
    }
    case 'task.delete': {
      needRoot();
      // what players already earned stays in the ledger (it may be in a signed root): only the task itself goes
      await db.delete(customTasks).where(eq(customTasks.id, Number(input.id))).run();
      await log('task.delete', `#${input.id}`);
      return { ok: true };
    }

    // ---- squads
    case 'squads.get': {
      needRoot();
      const week = weekOf(now);
      const q = String(input.q ?? '').trim().toLowerCase();
      const found = q ? await db.all(sql`SELECT s.id AS id, s.name AS name, s.link AS link, s.owner_id AS owner, (SELECT COUNT(*) FROM users u WHERE u.squad = s.id) AS members FROM squads s WHERE s.name_key LIKE ${'%' + q + '%'} OR CAST(s.id AS TEXT) = ${q} LIMIT 30`) : [];
      const total = Number((await one(sql`SELECT COUNT(*) AS n FROM squads`)).n ?? 0);
      const inSquads = Number((await one(sql`SELECT COUNT(*) AS n FROM users WHERE squad > 0`)).n ?? 0);
      return {
        week, total, inSquads,
        board: await squadBoard(week, 50), last: await squadBoard(week - 1, 3),
        found: found.map((r) => ({ id: Number(r.id), name: r.name, link: r.link || null, owner: Number(r.owner), members: Number(r.members) })),
      };
    }
    case 'squad.edit': {
      needRoot();
      const id = Number(input.id);
      const name = String(input.name ?? '').trim();
      const link = String(input.link ?? '').trim();
      if (!SQUAD_NAME.test(name)) fail('bad-name');
      if (link && !SQUAD_LINK.test(link)) fail('bad-link');
      const clash = await db.get(sql`SELECT id FROM squads WHERE name_key = ${name.toLowerCase()} AND id != ${id}`);
      if (clash) fail('name-taken');
      await db.update(squads).set({ name, nameKey: name.toLowerCase(), link }).where(eq(squads.id, id)).run();
      forgetBoards();
      await log('squad.edit', `#${id} ${name}`);
      return { ok: true };
    }
    case 'squad.delete': {
      needRoot();
      const id = Number(input.id);
      // members leave without the usual cooldown; EGG they earned stays theirs (the ledger rows keep the old squad id)
      await db.run(sql`UPDATE users SET squad = 0, squad_at = 0 WHERE squad = ${id}`);
      await db.delete(squads).where(eq(squads.id, id)).run();
      forgetBoards();
      await log('squad.delete', `#${id}`);
      return { ok: true };
    }

    // ---- broadcasts
    case 'broadcast.list': {
      needRoot();
      const sizes = {};
      for (const a of Object.keys(AUDIENCES)) sizes[a] = await audienceSize(a);
      return { audiences: AUDIENCES, sizes, list: await listBroadcasts() };
    }
    case 'broadcast.test': {
      needRoot();
      let b;
      try { b = validateBroadcast(input); } catch (e) { fail(String(e.message)); }
      try { await api.sendMessage(broadcastMessage(b, me)); } catch (e) { fail(`telegram: ${String(e?.message ?? e).slice(0, 120)}`); }
      return { ok: true };
    }
    case 'broadcast.create': {
      needRoot();
      let row;
      try { row = await createBroadcast(input, me, now); } catch (e) { fail(String(e.message)); }
      await log('broadcast.create', `#${row.id} ${row.audience} (${row.total})`);
      return row;
    }
    case 'broadcast.step': {
      needRoot();
      const row = await stepBroadcast(Number(input.id), now);
      if (!row) fail('no-broadcast');
      if (row.status === 'done' && row.finishedAt === now) await log('broadcast.done', `#${row.id} sent ${row.sent}, failed ${row.failed}`);
      return row;
    }
    case 'broadcast.pause': {
      needRoot();
      await pauseBroadcast(Number(input.id), Boolean(input.paused));
      await log('broadcast.pause', `#${input.id} ${input.paused ? 'paused' : 'resumed'}`);
      return { ok: true };
    }

    // ---- statistics
    case 'stats.full': {
      needRoot();
      const day = now - (now % 86400);
      const active = async (from) => Number((await one(sql`SELECT COUNT(DISTINCT tg_id) AS n FROM ledger WHERE ts >= ${from}`)).n ?? 0);
      const byKind = await db.all(sql`SELECT kind, COUNT(*) AS n, CAST(SUM(amount) AS TEXT) AS s FROM ledger GROUP BY kind ORDER BY SUM(amount) DESC`);
      const u = await one(sql`SELECT COUNT(*) AS users, SUM(CASE WHEN verified = 1 THEN 1 ELSE 0 END) AS wallets, SUM(CASE WHEN premium = 1 THEN 1 ELSE 0 END) AS premium, SUM(CASE WHEN banned = 1 THEN 1 ELSE 0 END) AS banned, SUM(CASE WHEN referrer IS NOT NULL THEN 1 ELSE 0 END) AS invited FROM users`);
      return {
        users: Number(u.users ?? 0), wallets: Number(u.wallets ?? 0), premium: Number(u.premium ?? 0), banned: Number(u.banned ?? 0), invited: Number(u.invited ?? 0),
        dau: await active(now - 86400), wau: await active(now - 7 * 86400), mau: await active(now - 30 * 86400), today: await active(day),
        issued: (await issued()).toString(), cap: MAX_SUPPLY.toString(),
        byKind: byKind.map((r) => ({ kind: r.kind, n: Number(r.n), sum: String(r.s ?? '0') })),
        daily: await daily(now, 30),
        langs: await langs(12),
        top: await leaderboard('all', now, 10),
      };
    }

    default:
      return fail('unknown-action');
  }
}
void ledger;

// maps keyed by kind id cannot cross the Serverless boundary as they are (see lib/wire.js)
export default async (input, ctx) => wire(await handle(input, ctx));
