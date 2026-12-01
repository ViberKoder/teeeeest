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

beforeEach(() => {
  resetDb();
  calls.length = 0;
  clock = T0;
  Date.now = () => clock * 1000;
  botState.memberCount = 1000;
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
  it('an existing player gets nothing and the egg stays hatchable', async () => {
    const s = user(2101);
    const old = user(2102);
    await tap(old, 'zz'); // old registers
    const data = await newEgg(s);
    const r = await tap(old, data);
    expect(r.text).toContain('already in Egg');
    expect(await bal(2102)).toBe(0n);
    const r2 = await tap(user(2103), data, { inline_message_id: 'im2' });
    expect(r2.text).toContain('+1 EGG');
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
    const d2 = await newEgg(A);
    expect((await tap(B, d2)).text).toContain('already in Egg'); // B is not new any more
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
