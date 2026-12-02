// @ts-nocheck
// Runs the REAL Serverless handlers (tgcloud/handlers/*) against a real SQLite database and a recording Bot API.
import { beforeEach, describe, expect, it } from 'vitest';
// @ts-expect-error shim
import { api, calls, db, resetDb, botState } from 'sdk';
// @ts-expect-error plain JS
import callback from '../tgcloud/handlers/callback_query.js';
// @ts-expect-error plain JS
import inline from '../tgcloud/handlers/inline_query.js';
// @ts-expect-error plain JS
import channelPost from '../tgcloud/handlers/channel_post.js';
// @ts-expect-error plain JS
import message from '../tgcloud/handlers/message.js';
// @ts-expect-error plain JS
import { balanceOf, credit, issued } from '../tgcloud/lib/ledger.js';
// @ts-expect-error plain JS
import { publishPost } from '../tgcloud/lib/posts.js';
// @ts-expect-error plain JS
import { sweepDrops } from '../tgcloud/lib/drops.js';
// @ts-expect-error plain JS
import { chats } from '../tgcloud/schema.js';
// @ts-expect-error plain JS
import { MAX_SUPPLY } from '../tgcloud/lib/config.js';
// @ts-expect-error plain JS
import { DEFAULT_KINDS, forgetKinds, saveKinds } from '../tgcloud/lib/kinds.js';
// @ts-expect-error plain JS
import { give, trayOf } from '../tgcloud/lib/tray.js';

const E = 1_000_000_000n;
const T0 = Math.floor(Date.UTC(2026, 11, 1, 12) / 1000);
let clock = T0;
const realNow = Date.now;
let qid = 0;

const user = (id: number, premium = false) => ({ id, is_bot: false, first_name: `u${id}`, language_code: 'en', ...(premium ? { is_premium: true } : {}) });
const bal = async (id: number) => BigInt(await balanceOf(id));
const lastAnswer = () => [...calls].reverse().find((c) => c.method === 'answerCallbackQuery')?.args;

async function tap(from: any, data: string, extra: any = {}) {
  await callback({ id: String(++qid), from, data, chat_instance: 'x', ...extra });
  return lastAnswer();
}
async function newEgg(sender: any, chatType = 'private') {
  calls.length = 0;
  await inline({ id: String(++qid), from: sender, query: '', offset: '', chat_type: chatType });
  const res = calls.find((c) => c.method === 'answerInlineQuery')!.args.results[0];
  return res.reply_markup.inline_keyboard[0][0].callback_data as string;
}
async function channelWithPost() {
  await db.insert(chats).values({ chatId: -100500, title: 'Egg', username: 'eggchan', kind: 'channel', isAdmin: 1, updatedAt: T0 }).run();
  const m = await publishPost({ chatId: -100500, username: 'eggchan', caption: null, by: 1, now: T0 });
  return { chat: { id: -100500, type: 'channel' }, message_id: m.message_id };
}

beforeEach(async () => {
  resetDb();
  calls.length = 0;
  clock = T0;
  Date.now = () => clock * 1000;
  botState.memberCount = 1000;
  forgetKinds();
  await saveKinds(DEFAULT_KINDS.map((x: any) => ({ ...x, weight: x.id === 1 ? 1 : 0 })), T0); // every egg hatches plain here
});
void realNow; void api;

describe('daily egg under the post', () => {
  it('pays 1 EGG once per UTC day, again tomorrow, and forwards the original post', async () => {
    const msg = await channelWithPost();
    const a = user(1001);
    let r = await tap(a, 'h', { message: msg });
    expect(r.text).toContain('+1 EGG');
    expect(await bal(1001)).toBe(E);
    expect(calls.some((c) => c.method === 'forwardMessage')).toBe(true);
    r = await tap(a, 'h', { message: msg });
    expect(r.text).toContain('already hatched today');
    expect(await bal(1001)).toBe(E);
    clock += 86400;
    await tap(a, 'h', { message: msg });
    expect(await bal(1001)).toBe(2n * E);
  });
  it('ignores posts that are not part of the game', async () => {
    const r = await tap(user(1002), 'h', { message: { chat: { id: -1, type: 'channel' }, message_id: 5 } });
    expect(r.text).toContain('not part of the game');
    expect(await bal(1002)).toBe(0n);
  });
});

describe('egg to a friend', () => {
  it('a new friend: both +1; the egg turns into 🐣 with the two buttons', async () => {
    const s = user(2001);
    const data = await newEgg(s);
    const r = await tap(user(2002), data, { inline_message_id: 'im1' });
    expect(r.text).toContain('+1 EGG');
    expect(await bal(2002)).toBe(E);
    expect(await bal(2001)).toBe(E);
    const edit = calls.find((c) => c.method === 'editMessageText')!.args;
    expect(edit.text).toBe('🐣');
    expect(edit.reply_markup.inline_keyboard[0].map((b: any) => b.text)).toEqual(['📱 Hatch App', 'Send 🥚']);
  });
  it('an existing player hatches for one of the sender\'s tray eggs; with an empty tray the egg stays hatchable', async () => {
    const s = user(2101);
    const old = user(2102);
    await tap(old, 'zz'); // old registers
    const data = await newEgg(s);
    const tray0 = (await trayOf(2101)).egg;
    for (let i = 0; i < tray0; i++) await tap(user(2150 + i), 'zz'); // registers more old players
    // spend the starting eggs on other existing players
    for (let i = 0; i < tray0; i++) expect((await tap(user(2150 + i), await newEgg(s), { inline_message_id: `s${i}` })).text).toContain('+1 EGG');
    expect((await trayOf(2101)).egg).toBe(0);
    const r = await tap(old, data);
    expect(r.text).toContain('out of eggs');
    expect(await bal(2102)).toBe(0n);
    const r2 = await tap(user(2103), data, { inline_message_id: 'im2' }); // a newcomer: free
    expect(r2.text).toContain('+1 EGG');
    await give(2101, 'egg', 1);
    expect((await tap(old, await newEgg(s), { inline_message_id: 'im3' })).text).toContain('+1 EGG');
    expect((await trayOf(2101)).egg).toBe(0);
  });
  it('cannot hatch your own egg; a forged egg is rejected', async () => {
    const s = user(2201);
    const data = await newEgg(s);
    expect((await tap(s, data)).text).toContain('own egg');
    const forged = data.replace(/:[0-9a-f]{10}$/, ':0000000000');
    expect((await tap(user(2202), forged)).text).toContain('not valid');
    expect(await bal(2202)).toBe(0n);
  });
  it('one egg, one tapper', async () => {
    const data = await newEgg(user(2301));
    await tap(user(2302), data, { inline_message_id: 'a' });
    const r = await tap(user(2303), data, { inline_message_id: 'a' });
    expect(r.text).toContain('already hatched');
    expect(await bal(2303)).toBe(0n);
  });
  it('a pair earns once; the friend can send one reply egg', async () => {
    const A = user(2401), B = user(2402);
    const d1 = await newEgg(A);
    await tap(B, d1, { inline_message_id: 'p1' }); // A->B paid
    await give(2401, 'egg', -100); // no tray eggs left for players already in Egg
    const d2 = await newEgg(A);
    expect((await tap(B, d2)).text).toContain('out of eggs'); // B is not new any more: it would cost A a tray egg
    const d3 = await newEgg(B);
    const r = await tap(A, d3, { inline_message_id: 'p2' }); // reply egg B->A pays once
    expect(r.text).toContain('+1 EGG');
    expect(await bal(2401)).toBe(2n * E); // 1 as sender of the first egg + 1 for hatching the reply egg
  });
});

describe('Premium', () => {
  it('Premium sender earns 3, new normal friend 1', async () => {
    const data = await newEgg(user(3001, true));
    await tap(user(3002), data, { inline_message_id: 'x' });
    expect(await bal(3001)).toBe(3n * E);
    expect(await bal(3002)).toBe(E);
  });
  it('a new Premium friend: 3 for them and 3 for the sender', async () => {
    const data = await newEgg(user(3101));
    await tap(user(3102, true), data, { inline_message_id: 'x' });
    expect(await bal(3101)).toBe(3n * E);
    expect(await bal(3102)).toBe(3n * E);
  });
});

describe('egg in a channel', () => {
  it('has as many activations as subscribers, pays only new players, bursts after 24h', async () => {
    botState.memberCount = 3;
    const sender = user(4001);
    const data = await newEgg(sender, 'channel');
    expect(data.startsWith('c:')).toBe(true);
    await channelPost({ message_id: 77, chat: { id: -100777, type: 'channel' }, via_bot: { username: 'hatchapp' }, reply_markup: { inline_keyboard: [[{ text: 'x', callback_data: data }]] } });
    expect(calls.some((c) => c.method === 'editMessageReplyMarkup' && JSON.stringify(c.args).includes('3 left'))).toBe(true);
    const msg = { chat: { id: -100777, type: 'channel' }, message_id: 77 };
    // an existing player gets nothing
    await tap(user(4100), 'zz');
    expect((await tap(user(4100), data, { message: msg })).text).toContain('only players new');
    for (const id of [4002, 4003]) expect((await tap(user(id), data, { message: msg })).text).toContain('+1 EGG');
    expect(await bal(4001)).toBe(2n * E);
    // the last activation bursts it
    await tap(user(4004), data, { message: msg });
    expect((await tap(user(4005), data, { message: msg })).text).toContain('burst');
    // a fresh egg bursts by time
    const d2 = await newEgg(sender, 'channel');
    await channelPost({ message_id: 78, chat: { id: -100777, type: 'channel' }, via_bot: { username: 'hatchapp' }, reply_markup: { inline_keyboard: [[{ text: 'x', callback_data: d2 }]] } });
    clock += 86400 + 1;
    calls.length = 0;
    await sweepDrops(clock);
    expect(calls.some((c) => c.method === 'editMessageText' && c.args.text.includes('burst'))).toBe(true);
    expect((await tap(user(4006), d2, { message: { chat: { id: -100777, type: 'channel' }, message_id: 78 } })).text).toContain('burst');
  });
});

describe('forward of the post', () => {
  it('pays once per player per group per day, only in groups with enough people', async () => {
    const msg = await channelWithPost();
    const fwd = (id: number, chat: number) => message({ from: user(id), chat: { id: chat, type: 'supergroup' }, forward_origin: { type: 'channel', chat: msg.chat, message_id: msg.message_id }, text: 'x' });
    await fwd(5001, -200);
    await fwd(5001, -200);
    expect(await bal(5001)).toBe(E);
    await fwd(5001, -201);
    expect(await bal(5001)).toBe(2n * E);
    botState.memberCount = 2;
    await fwd(5002, -202);
    expect(await bal(5002)).toBe(0n);
  });
});

describe('1 billion limit', () => {
  it('never promises more than the supply', async () => {
    await db.run((await import('drizzle-orm')).sql`INSERT INTO supply (id, issued) VALUES (1, ${(MAX_SUPPLY - 2n * E).toString()})`);
    expect(await credit({ tgId: 6001, amount: E, kind: 'post', ref: 'a', now: T0 })).toBe('ok');
    expect(await credit({ tgId: 6001, amount: E, kind: 'post', ref: 'b', now: T0 })).toBe('ok');
    expect(await credit({ tgId: 6001, amount: E, kind: 'post', ref: 'c', now: T0 })).toBe('supply');
    expect(await issued()).toBe(MAX_SUPPLY);
    expect(await bal(6001)).toBe(2n * E);
  });
});

// ---------------------------------------------------------------- squads, tasks, leaderboard
// @ts-expect-error plain JS
import squadEp from '../tgcloud/endpoints/squad.js';
// @ts-expect-error plain JS
import boardEp from '../tgcloud/endpoints/leaderboard.js';
// @ts-expect-error plain JS
import tasksEp from '../tgcloud/endpoints/tasks.js';
// @ts-expect-error plain JS
import { forgetBoards, settleSquads, weekOf } from '../tgcloud/lib/squads.js';

const ctx = (u: any) => ({ initData: { user: u } });
const sq = (u: any, input: any) => squadEp(input, ctx(u));
const code = async (p: Promise<any>) => p.then(() => 'ok', (e: any) => e?.code ?? e?.message);
const hatch = async (id: number, msg: any) => tap(user(id), 'h', { message: msg });

describe('squads', () => {
  beforeEach(() => forgetBoards());

  it('needs a first hatch to create; scores only what members earn while inside; frees the name when empty', async () => {
    const msg = await channelWithPost();
    const a = user(7001), b = user(7002);
    expect(await code(sq(a, { action: 'create', name: 'Golden Yolks' }))).toBe('hatch-first');
    await hatch(7001, msg); // earned BEFORE the squad existed: does not count for it
    const made = await sq(a, { action: 'create', name: 'Golden Yolks' });
    expect(made.me.name).toBe('Golden Yolks');
    await hatch(7002, msg);
    expect(await code(sq(b, { action: 'create', name: 'golden yolks' }))).toBe('name-taken');
    await sq(b, { action: 'join', id: made.me.id });
    clock += 86400; // next day: both hatch inside the squad
    await hatch(7001, msg); await hatch(7002, msg);
    const st = await sq(a, { action: 'state' });
    expect(st.me.members).toBe(2);
    expect(BigInt(st.me.score)).toBe(2n * E);
    expect(st.members.map((m: any) => m.id).sort()).toEqual([7001, 7002]);
    expect(st.board[0].id).toBe(made.me.id);
    // leaving needs a day; the last one out deletes the squad and frees its name
    await sq(b, { action: 'leave' });
    await sq(a, { action: 'leave' });
    expect((await sq(a, { action: 'find', q: 'golden' })).found).toEqual([]);
  });

  it('validates names and links, and the squad cooldown', async () => {
    const msg = await channelWithPost();
    await hatch(7010, msg);
    expect(await code(sq(user(7010), { action: 'create', name: '!!' }))).toBe('bad-name');
    expect(await code(sq(user(7010), { action: 'create', name: 'Fine Name', link: 'http://evil' }))).toBe('bad-link');
    const m = await sq(user(7010), { action: 'create', name: 'Fine Name', link: 'https://t.me/finechat' });
    expect(await code(sq(user(7010), { action: 'join', id: m.me.id + 1 }))).toBe('cooldown');
  });

  it('pays the best three squads of a finished week to every member who scored, once, within the supply', async () => {
    const msg = await channelWithPost();
    const ids = [8001, 8002, 8003, 8004];
    for (const id of ids) await hatch(id, msg); // 4 players with a balance
    clock += 86400;
    const first = await sq(user(8001), { action: 'create', name: 'Alpha Team' });
    const second = await sq(user(8003), { action: 'create', name: 'Beta Team' });
    await sq(user(8002), { action: 'join', id: first.me.id });
    await sq(user(8004), { action: 'join', id: second.me.id });
    // Alpha has two players scoring today, Beta one
    await hatch(8001, msg); await hatch(8002, msg); await hatch(8003, msg);
    const before = await Promise.all(ids.map(bal));
    clock += 8 * 86400; // the week is over
    await settleSquads(clock);
    await settleSquads(clock); // a second settlement pays nothing more
    const after = await Promise.all(ids.map(bal));
    const gain = after.map((x, i) => x - before[i]);
    expect(gain).toEqual([50n * E, 50n * E, 25n * E, 0n]); // 8004 never scored for Beta
    expect(await issued()).toBe(after.reduce((x, y) => x + y, 0n));
  });

  it('settles a big squad in chunks without paying anyone twice', async () => {
    const msg = await channelWithPost();
    await hatch(8100, msg);
    clock += 86400;
    const made = await sq(user(8100), { action: 'create', name: 'Crowd' });
    for (let i = 1; i <= 160; i++) { await hatch(8100 + i, msg); await sq(user(8100 + i), { action: 'join', id: made.me.id }); }
    clock += 86400;
    for (let i = 0; i <= 160; i++) await hatch(8100 + i, msg);
    clock += 7 * 86400;
    await settleSquads(clock);
    const firstPass = (await Promise.all(Array.from({ length: 160 }, (_, i) => bal(8101 + i)))).filter((x) => x === 52n * E || x === 51n * E).length;
    void firstPass;
    await settleSquads(clock);
    await settleSquads(clock);
    const paid = (await Promise.all(Array.from({ length: 160 }, (_, i) => bal(8101 + i)))).filter((x) => x === 1n * E + 1n * E + 50n * E).length;
    expect(paid).toBe(160);
  });
});

describe('leaderboard', () => {
  it('ranks players by what they earned by playing, not by tasks, and tells the caller their place', async () => {
    const msg = await channelWithPost();
    await hatch(9001, msg); await hatch(9002, msg);
    await tap(user(9002), 'h', { message: msg });
    await credit({ tgId: 9003, amount: 500n * E, kind: 'task', ref: 'task:x:9003', now: clock }); // a task: does not count
    await credit({ tgId: 9001, amount: 5n * E, kind: 'forward', ref: 'f1', now: clock });
    const r = await boardEp({ scope: 'week' }, ctx(user(9001)));
    expect(r.top.map((p: any) => p.id)).toEqual([9001, 9002]);
    expect(r.me).toMatchObject({ rank: 1, score: (6n * E).toString() });
    const out = await boardEp({ scope: 'week' }, ctx(user(9009)));
    expect(out.me.rank).toBeNull();
  });
});

describe('tasks', () => {
  it('pay once, only for players who played, and only for what the server can see', async () => {
    const msg = await channelWithPost();
    const p = user(9101, true);
    let t = await tasksEp({}, ctx(p));
    expect(t.list.every((x: any) => !x.done)).toBe(true); // premium but never played: nothing
    await hatch(9101, msg);
    t = await tasksEp({}, ctx(p));
    expect(t.list.find((x: any) => x.id === 'premium').done).toBe(true);
    const bonus = await bal(9101);
    expect(bonus).toBe(E + 10n * E); // the post pays 1 (Premium counts only for friend eggs), the Premium task 10
    await tasksEp({}, ctx(p));
    expect(await bal(9101)).toBe(bonus); // once
    const q = user(9102);
    await hatch(9102, msg);
    await sq(q, { action: 'create', name: 'Tasky Squad' });
    t = await tasksEp({}, ctx(q));
    expect(t.list.find((x: any) => x.id === 'squad').done).toBe(true);
    expect(t.list.find((x: any) => x.id === 'friend').done).toBe(false);
  });

  it('friend tasks follow the pairs that actually paid', async () => {
    const sender = user(9201);
    await ensureUserForTest(9201);
    for (let i = 1; i <= 3; i++) {
      const data = await newEgg(sender);
      await tap(user(9210 + i), data); // a brand-new friend taps the egg
    }
    const t = await tasksEp({}, ctx(sender));
    expect(t.list.find((x: any) => x.id === 'friend').done).toBe(true);
    expect(t.list.find((x: any) => x.id === 'friends3').done).toBe(true);
  });
});
async function ensureUserForTest(id: number) {
  const { ensureUser } = await import('../tgcloud/lib/ledger.js');
  await ensureUser(id, T0, 'en', false);
}
