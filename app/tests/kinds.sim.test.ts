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
void message; void chosen;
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
  it('starting eggs, one more per period, the timer waits while the tray is full; the tray holds plain eggs only', async () => {
    await setSetting('tray_start', '3', T0);
    await setSetting('tray_every', '10800', T0);
    await credit({ tgId: 1, amount: 0n, kind: 'x', ref: 'x', now: T0 }); // creates the user
    await saveKinds(DEFAULT_KINDS.map((x: any) => ({ ...x, weight: x.id === 2 ? 1 : 0 })), T0); // hatches would roll golden
    let r = await refill(1, T0, await S());
    expect(r.tray).toEqual({ egg: 3, golden: 0, diamond: 0, cocoon: 0 });
    expect(r.next).toBe(10800);
    r = await refill(1, T0 + 10800 * 10, await S()); // 10 periods, room for 2
    expect(r.tray.egg).toBe(5);
    expect(r.next).toBeNull();
  });
});

const only = (id: number, extra: any = {}) => saveKinds(DEFAULT_KINDS.map((x: any) => ({ ...x, weight: x.id === id ? 1 : 0, ...(x.id === id ? extra : {}) })), T0);

describe('a plain egg that hatches into a kind', () => {
  it('goes out as a plain 🥚, the kind is rolled at Hatch: a golden one pays the golden token to both, not EGG', async () => {
    await only(2, { customEmojiId: '5368324170671202286' });
    const res = await inlineResults(user(10));
    expect(res.map((r: any) => r.title)).toEqual(['🥚 Send an egg']);
    expect(res[0].input_message_content.message_text).toBe('🥚');
    expect(res[0].input_message_content.entities).toBeUndefined();
    const ans = await tap(user(11), dataOf(res[0]), { inline_message_id: 'g1' });
    expect(ans.text).toContain('Golden egg');
    expect(ans.text).toContain('+1 Golden egg token');
    const bA = await kindBalances(10), bB = await kindBalances(11);
    expect(bA[2]).toBe(String(E));
    expect(bB[2]).toBe(String(E));
    expect(bA[1]).toBe('0');
    // the message turns into the golden egg's animated emoji
    const edit = calls.find((c) => c.method === 'editMessageText')!.args;
    expect(edit.text).toBe('🌟');
    expect(edit.entities).toEqual([{ type: 'custom_emoji', offset: 0, length: '🌟'.length, custom_emoji_id: '5368324170671202286' }]);
    expect((await tap(user(12), dataOf(res[0]), { inline_message_id: 'g1' })).text).toContain('already hatched');
  });
  it('a newcomer costs the sender nothing; a player already in Egg can hatch too, for one tray egg', async () => {
    await only(1);
    await credit({ tgId: 21, amount: 0n, kind: 'x', ref: 'old21', now: T0 }); // 21 and 22 are already in Egg
    await credit({ tgId: 22, amount: 0n, kind: 'x', ref: 'old22', now: T0 });
    // an empty tray: newcomers still hatch
    let [e] = await inlineResults(user(20));
    expect((await tap(user(30), dataOf(e), { inline_message_id: 'n' })).text).toContain('+1 EGG');
    [e] = await inlineResults(user(20));
    expect((await tap(user(21), dataOf(e), { inline_message_id: 'o1' })).text).toContain('out of eggs');
    expect((await kindBalances(21))[1]).toBe('0');
    // one tray egg: one existing player hatches, the next one finds the tray empty
    await give(20, 'egg', 1);
    expect((await tap(user(21), dataOf(e), { inline_message_id: 'o1' })).text).toContain('+1 EGG'); // the same egg, now hatchable
    expect((await trayOf(20)).egg).toBe(0);
    [e] = await inlineResults(user(20));
    expect((await tap(user(22), dataOf(e), { inline_message_id: 'o2' })).text).toContain('out of eggs');
    // with the panel switch on, existing players hatch for free
    await setSetting('egg_unlimited', '1', T0);
    expect((await tap(user(22), dataOf(e), { inline_message_id: 'o2' })).text).toContain('+1 EGG');
  });
  it('the kind cap holds like the 1 billion does', async () => {
    await only(4);
    await setSetting('cap_cocoon', '1', T0);
    const [c1] = await inlineResults(user(50));
    expect((await tap(user(51), dataOf(c1), { inline_message_id: 'c1' })).text).toContain('+1 Cocoon egg'); // tapper got the last one
    const [c2] = await inlineResults(user(50));
    expect((await tap(user(52), dataOf(c2), { inline_message_id: 'c2' })).text).toMatch(/cocoon eggs are out/i);
  });
});

describe('sending from the app (shareMessage)', () => {
  it('prepares a plain 🥚 without taking anything; state lists who hatched and what', async () => {
    await only(3);
    await credit({ tgId: 70, amount: 0n, kind: 'x', ref: 'z', now: T0 });
    const p = await eggsEp({ action: 'prepare', kind: 'diamond' }, ctx(70));
    const saved = calls.find((c) => c.method === 'savePreparedInlineMessage')!.args;
    expect(saved.user_id).toBe(70);
    expect(saved.result.input_message_content.message_text).toBe('🥚');
    expect(p.id).toMatch(/^prep/);
    expect(p.reserved).toBe(false);
    const data = saved.result.reply_markup.inline_keyboard[0][0].callback_data;
    await tap(user(72), data, { inline_message_id: 'z' });
    const st = await eggsEp({ action: 'state' }, ctx(70));
    expect(st.hatched[0]).toMatchObject({ who: 72, kind: 'diamond', amount: String(E) });
  });
});
