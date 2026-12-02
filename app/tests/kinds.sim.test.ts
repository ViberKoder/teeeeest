// @ts-nocheck
// Egg kinds (SFT): drops into the tray, real sends (inline and the app's prepared messages), per-kind payouts and caps,
// eggs flying back, admin tasks and the custom emoji helper. Runs the real handlers against SQLite and a recording Bot API.
import { beforeEach, describe, expect, it } from 'vitest';
// @ts-expect-error shim
import { calls, db, resetDb, botState } from 'sdk';
// @ts-expect-error plain JS
import callback from '../tgcloud/handlers/callback_query.js';
// @ts-expect-error plain JS
import inline from '../tgcloud/handlers/inline_query.js';
// @ts-expect-error plain JS
import chosen from '../tgcloud/handlers/chosen_inline_result.js';
// @ts-expect-error plain JS
import message from '../tgcloud/handlers/message.js';
void message;
// @ts-expect-error plain JS
import eggsRaw from '../tgcloud/endpoints/eggs.js';
import { boundary } from './boundary';
const eggsEp = (i: any, c: any) => boundary(eggsRaw(i, c));
// @ts-expect-error plain JS
// @ts-expect-error plain JS
import { credit, kindBalances } from '../tgcloud/lib/ledger.js';
// @ts-expect-error plain JS
import { DEFAULT_KINDS, forgetKinds, rollGameKind, saveKinds } from '../tgcloud/lib/kinds.js';
// @ts-expect-error plain JS
import { give, refill, trayOf } from '../tgcloud/lib/tray.js';
// @ts-expect-error plain JS
import { clearSettingsCache, getSettings, setSetting } from '../tgcloud/lib/settings.js';

const E = 1_000_000_000n;
const T0 = Math.floor(Date.UTC(2026, 11, 2, 12) / 1000);
let clock = T0;
let qid = 0;
const user = (id: number, premium = false) => ({ id, is_bot: false, first_name: `u${id}`, language_code: 'en', ...(premium ? { is_premium: true } : {}) });
const ctx = (id: number) => ({ initData: { user: user(id) } });
const lastAnswer = () => [...calls].reverse().find((c) => c.method === 'answerCallbackQuery')?.args;
const tap = async (from: any, data: string, extra: any = {}) => { await callback({ id: String(++qid), from, data, chat_instance: 'x', ...extra }); return lastAnswer(); };
async function inlineResults(from: any, query = '') {
  calls.length = 0;
  await inline({ id: String(++qid), from, query, offset: '', chat_type: 'private' });
  return calls.find((c) => c.method === 'answerInlineQuery')!.args.results;
}
const dataOf = (r: any) => r.reply_markup.inline_keyboard[0][0].callback_data as string;
const S = () => getSettings();

beforeEach(async () => {
  resetDb();
  calls.length = 0;
  clock = T0;
  Date.now = () => clock * 1000;
  forgetKinds();
  clearSettingsCache();
  await setSetting('tray_start', '0', T0); // the starting eggs are random: tests give eggs by hand
});

describe('drops', () => {
  it('rolls kinds by the panel weights, never a zero-weight or disabled kind', () => {
    const k = (w: number[], off: number[] = []) => DEFAULT_KINDS.map((x: any, i: number) => ({ ...x, weight: w[i], enabled: off.includes(x.id) ? 0 : 1 }));
    const odds = k([70, 20, 2, 8]);
    expect(rollGameKind(odds, 0)).toBe('egg');
    expect(rollGameKind(odds, 0.699)).toBe('egg');
    expect(rollGameKind(odds, 0.70)).toBe('golden');
    expect(rollGameKind(odds, 0.905)).toBe('diamond');
    expect(rollGameKind(odds, 0.925)).toBe('cocoon');
    expect(rollGameKind(k([0, 0, 5, 0]), 0.99)).toBe('diamond');
    expect(rollGameKind(k([0, 50, 50, 0], [2]), 0.01)).toBe('diamond');
  });
  it('starting eggs, one more per period, the timer waits while the tray is full', async () => {
    await setSetting('tray_start', '3', T0);
    await credit({ tgId: 1, amount: 0n, kind: 'x', ref: 'x', now: T0 }); // creates the user
    await saveKinds(DEFAULT_KINDS.map((x: any) => ({ ...x, weight: x.id === 2 ? 1 : 0 })), T0); // every roll: golden
    const gold = () => 0.5;
    let r = await refill(1, T0, await S(), gold);
    expect(r.tray.golden).toBe(3);
    expect(r.next).toBe(10800);
    r = await refill(1, T0 + 10800 * 10, await S(), gold); // 10 periods, room for 2
    expect(r.tray.golden).toBe(5);
    expect(r.next).toBeNull();
    // a plain egg drop is not stored while plain eggs are unlimited
    await setSetting('egg_unlimited', '1', T0);
    await saveKinds(DEFAULT_KINDS, T0);
    await credit({ tgId: 2, amount: 0n, kind: 'x', ref: 'y', now: T0 });
    r = await refill(2, T0, await S(), () => 0.01);
    expect(r.tray).toEqual({ egg: 0, golden: 0, diamond: 0, cocoon: 0 });
    expect(r.dropped).toEqual(['egg', 'egg', 'egg']);
  });
});

describe('golden egg in a chat', () => {
  it('shows only kinds the player holds; hatching pays the golden token to both, not EGG; the tray loses one', async () => {
    const A = user(10), B = user(11);
    await setSetting('tray_start', '0', T0);
    let res = await inlineResults(A);
    expect(res.map((r: any) => r.title)).toEqual(['🥚 Send an egg']);
    await give(10, 'golden', 2);
    res = await inlineResults(A);
    expect(res.map((r: any) => r.title)).toEqual(['🥚 Send an egg', '🌟 Send a golden egg']);
    res = await inlineResults(A, 'golden');
    expect(res).toHaveLength(1);
    expect(res[0].input_message_content.message_text).toBe('🌟');
    const ans = await tap(B, dataOf(res[0]), { inline_message_id: 'g1' });
    expect(ans.text).toContain('+1 Golden egg');
    const bA = await kindBalances(10), bB = await kindBalances(11);
    expect(bA[2]).toBe(String(E));
    expect(bB[2]).toBe(String(E));
    expect(bA[1]).toBe('0');
    expect((await trayOf(10)).golden).toBe(1);
    const edit = calls.find((c) => c.method === 'editMessageText')!.args;
    expect(edit.text).toBe('🐣');
  });
  it('a rare egg from an empty tray pays nothing, and the same golden egg can not be hatched twice', async () => {
    await give(20, 'golden', 1);
    const [, g] = await inlineResults(user(20));
    const g2 = (await inlineResults(user(20), 'golden'))[0];
    await tap(user(21), dataOf(g), { inline_message_id: 'a' });
    const r = await tap(user(22), dataOf(g2), { inline_message_id: 'b' }); // the tray is empty now
    expect(r.text).toContain('no golden eggs left');
    expect((await kindBalances(22))[2]).toBe('0');
    const again = await tap(user(23), dataOf(g), { inline_message_id: 'a' });
    expect(again.text).toContain('already hatched');
  });
  it('a chosen inline result takes the egg out of the tray at once', async () => {
    await give(30, 'diamond', 1);
    const res = await inlineResults(user(30), 'diamond');
    await chosen({ result_id: res[0].id, from: user(30), query: 'diamond', inline_message_id: 'd1' });
    expect((await trayOf(30)).diamond).toBe(0);
    const r = await tap(user(31), dataOf(res[0]), { inline_message_id: 'd1' });
    expect(r.text).toContain('+1 Diamond egg');
  });
  it('the configured animated emoji goes out as a custom_emoji entity', async () => {
    await saveKinds(DEFAULT_KINDS.map((x: any) => (x.id === 2 ? { ...x, customEmojiId: '5368324170671202286' } : x)), T0);
    await give(40, 'golden', 1);
    const [g] = await inlineResults(user(40), 'golden');
    expect(g.input_message_content.entities).toEqual([{ type: 'custom_emoji', offset: 0, length: '🌟'.length, custom_emoji_id: '5368324170671202286' }]);
    await tap(user(41), dataOf(g), { inline_message_id: 'x' });
    const edit = calls.find((c) => c.method === 'editMessageText')!.args;
    expect(edit.text).toBe('🐣');
  });
  it('the kind cap holds like the 1 billion does', async () => {
    await setSetting('cap_cocoon', '1', T0);
    await give(50, 'cocoon', 2);
    const [c1] = await inlineResults(user(50), 'cocoon');
    expect((await tap(user(51), dataOf(c1), { inline_message_id: 'c1' })).text).toContain('+1 Cocoon egg'); // tapper got the last one
    const [c2] = await inlineResults(user(50), 'cocoon');
    expect((await tap(user(52), dataOf(c2), { inline_message_id: 'c2' })).text).toMatch(/cocoon eggs are out/i);
  });
});

describe('sending from the app (shareMessage)', () => {
  it('prepares a real message, takes the egg, gives it back on cancel, and an unhatched egg flies back after a day', async () => {
    await give(60, 'golden', 2);
    const p = await eggsEp({ action: 'prepare', kind: 'golden' }, ctx(60));
    const saved = calls.find((c) => c.method === 'savePreparedInlineMessage')!.args;
    expect(saved.user_id).toBe(60);
    expect(saved.result.input_message_content.message_text).toBe('🌟');
    expect(p.id).toMatch(/^prep/);
    expect((await trayOf(60)).golden).toBe(1);
    // cancelled share
    expect((await eggsEp({ action: 'cancel', key: p.key }, ctx(60))).returned).toBe(true);
    expect((await trayOf(60)).golden).toBe(2);
    const data = saved.result.reply_markup.inline_keyboard[0][0].callback_data;
    expect((await tap(user(61), data, { inline_message_id: 'q' })).text).toContain('flew back');
    // a sent egg that nobody hatched
    await eggsEp({ action: 'prepare', kind: 'golden' }, ctx(60));
    let st = await eggsEp({ action: 'state' }, ctx(60));
    expect(st.pending).toHaveLength(1);
    expect(st.tray.golden).toBe(1);
    clock += 86400 + 1;
    st = await eggsEp({ action: 'state' }, ctx(60));
    expect(st.pending).toHaveLength(0);
    expect(st.tray.golden).toBeGreaterThanOrEqual(2);
  });
  it('an empty tray can not prepare a rare egg; state lists who hatched', async () => {
    await credit({ tgId: 70, amount: 0n, kind: 'x', ref: 'z', now: T0 });
    await eggsEp({ action: 'state' }, ctx(70)); // starting eggs dropped
    await db.run({ queryChunks: [] } as any).catch(() => null);
    await expect(eggsEp({ action: 'prepare', kind: 'diamond' }, ctx(71))).rejects.toThrow(/tray-empty|prepare/);
    const p = await eggsEp({ action: 'prepare', kind: 'egg' }, ctx(70));
    const data = calls.filter((c) => c.method === 'savePreparedInlineMessage').pop()!.args.result.reply_markup.inline_keyboard[0][0].callback_data;
    await tap(user(72), data, { inline_message_id: 'z' });
    const st = await eggsEp({ action: 'state' }, ctx(70));
    expect(st.hatched[0]).toMatchObject({ who: 72, kind: 'egg', amount: String(E) });
    void p;
  });
});

