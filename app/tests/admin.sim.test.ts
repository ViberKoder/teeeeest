// @ts-nocheck
// The owner's panel endpoint (tgcloud/endpoints/admin.js) against a real SQLite database and the recording Bot API:
// owner-only access, egg kinds and drop chances, custom tasks (and the player's side of them), squads, broadcasts, stats, the SFT cert.
import { beforeEach, describe, expect, it } from 'vitest';
import { keyPairFromSeed, sign } from '@ton/crypto';
import { Address, beginCell } from '@ton/core';
// @ts-expect-error shim
import { calls, db, resetDb, botState, BOT_ID } from 'sdk';
// @ts-expect-error plain JS
import adminRaw from '../tgcloud/endpoints/admin.js';
import { boundary } from './boundary';
const admin = (i: any, c: any) => boundary(adminRaw(i, c));
// @ts-expect-error plain JS
import tasks from '../tgcloud/endpoints/tasks.js';
// @ts-expect-error plain JS
import { balanceOf, credit } from '../tgcloud/lib/ledger.js';
// @ts-expect-error plain JS
import { rollKind, getKinds, forgetKinds } from '../tgcloud/lib/kinds.js';
// @ts-expect-error plain JS
import { ADMINS } from '../tgcloud/lib/config.js';
// @ts-expect-error plain JS
import { squads, users } from '../tgcloud/schema.js';

const OWNER = ADMINS[0];
const E = 1_000_000_000n;
const T0 = Math.floor(Date.UTC(2026, 11, 1, 12) / 1000);
let clock = T0;
const as = (id: number) => (input: any) => admin(input, { initData: { user: { id } } });
const own = as(OWNER);
const fails = async (p: Promise<unknown>) => { try { await p; } catch (e: any) { return e.data?.code ?? e.message; } return null; };
const play = (id: number) => credit({ tgId: id, amount: E, kind: 'post', ref: `post:x:${id}`, now: clock });

beforeEach(() => {
  resetDb();
  forgetKinds();
  calls.length = 0;
  clock = T0;
  Date.now = () => clock * 1000;
  botState.members = {};
  botState.blocked = new Set();
});

describe('access', () => {
  it('only admins open the panel, and only the owner reaches the owner sections', async () => {
    expect(await fails(as(777)({ action: 'overview' }))).toBe('forbidden');
    await own({ action: 'team.add', tgId: 555 });
    const ov = await as(555)({ action: 'overview' });
    expect(ov.owner).toBe(false);
    for (const action of ['kinds.get', 'tasks.get', 'squads.get', 'broadcast.list', 'stats.full', 'multi.set', 'cert.set']) {
      expect(await fails(as(555)({ action }))).toBe('root-only');
    }
    expect((await own({ action: 'overview' })).owner).toBe(true);
  });
});

describe('egg kinds', () => {
  it('defaults to egg, golden, diamond, cocoon; saves weights; rolls by weight', async () => {
    const r = await own({ action: 'kinds.get' });
    expect(r.kinds.map((k) => k.slug)).toEqual(['egg', 'gold', 'diamond', 'cocoon']);
    expect(Math.round(Object.values(r.chances).reduce((a: number, b: any) => a + b, 0))).toBe(100);
    const next = r.kinds.map((k) => ({ ...k, weight: k.slug === 'egg' ? 1 : k.slug === 'gold' ? 1 : 0, customEmojiId: k.slug === 'gold' ? '5368324170671202286' : '' }));
    const saved = await own({ action: 'kinds.save', kinds: next });
    expect(saved.chances[1]).toBe(50);
    expect(saved.chances[3]).toBe(0);
    const ks = await getKinds();
    expect(rollKind(ks, 0.1).slug).toBe('egg');
    expect(rollKind(ks, 0.9).slug).toBe('gold');
    expect(ks.find((k) => k.slug === 'gold').customEmojiId).toBe('5368324170671202286');
  });
  it('refuses a list where nothing can drop, duplicates and bad emoji ids', async () => {
    const { kinds } = await own({ action: 'kinds.get' });
    expect(await fails(own({ action: 'kinds.save', kinds: kinds.map((k) => ({ ...k, weight: 0 })) }))).toMatch(/at least one/);
    expect(await fails(own({ action: 'kinds.save', kinds: [...kinds, { ...kinds[0], slug: 'other' }] }))).toMatch(/same id/);
    expect(await fails(own({ action: 'kinds.save', kinds: kinds.map((k, i) => (i ? k : { ...k, customEmojiId: 'abc' })) }))).toMatch(/digits/);
  });
  it('looks up custom emoji ids', async () => {
    const r = await own({ action: 'emoji.lookup', ids: ['5368324170671202286', 'nope'] });
    expect(r.stickers).toEqual([{ id: '5368324170671202286', emoji: '🥚', animated: true, set: null }]);
  });
});

describe('custom tasks', () => {
  const player = (id: number, input: any = {}) => tasks(input, { initData: { user: { id, language_code: 'en' } } });

  it('channel task: needs the bot as admin to save, pays a player who joined, once', async () => {
    expect(await fails(own({ action: 'task.save', task: { type: 'channel', title: 'Join Egg News', chat: '@eggnews', reward: '5' } }))).toMatch(/administrator/);
    botState.members[`@eggnews:${BOT_ID}`] = 'administrator';
    const { id } = await own({ action: 'task.save', task: { type: 'channel', title: 'Join Egg News', chat: 'https://t.me/eggnews', reward: '5' } });
    const list = await player(2001);
    expect(list.custom).toEqual([expect.objectContaining({ id: `ct${id}`, title: 'Join Egg News', url: 'https://t.me/eggnews', done: false, reward: (5n * E).toString() })]);
    expect(await player(2001, { action: 'check', id: `ct${id}` })).toEqual({ ok: false, reason: 'play-first' });
    await play(2001);
    expect(await player(2001, { action: 'check', id: `ct${id}` })).toEqual({ ok: false, reason: 'not-joined' });
    botState.members[`@eggnews:2001`] = 'member';
    expect(await player(2001, { action: 'check', id: `ct${id}` })).toEqual({ ok: true });
    expect(await player(2001, { action: 'check', id: `ct${id}` })).toEqual({ ok: true, again: true });
    expect(BigInt(await balanceOf(2001))).toBe(6n * E);
    const t = await own({ action: 'tasks.get' });
    expect(t.custom[0].done).toBe(1);
    expect(t.builtin.map((b) => b.id)).toContain('premium');
  });
  it('code task: the secret never reaches the player; wrong code pays nothing; off and deleted tasks vanish', async () => {
    const { id } = await own({ action: 'task.save', task: { type: 'code', title: 'Secret word', code: 'Golden Egg', reward: '2.5' } });
    await play(2002);
    const list = await player(2002);
    expect(JSON.stringify(list.custom)).not.toContain('Golden');
    expect((await player(2002, { action: 'check', id: `ct${id}`, code: 'silver' })).reason).toBe('wrong-code');
    expect((await player(2002, { action: 'check', id: `ct${id}`, code: ' golden egg ' })).ok).toBe(true);
    expect(BigInt(await balanceOf(2002))).toBe(E + 2_500_000_000n);
    await own({ action: 'task.toggle', id, active: false });
    expect((await player(2003)).custom).toEqual([]);
    await own({ action: 'task.delete', id });
    expect((await own({ action: 'tasks.get' })).custom).toEqual([]);
    expect(BigInt(await balanceOf(2002))).toBe(E + 2_500_000_000n); // what was earned stays
  });
  it('link task and validation', async () => {
    expect(await fails(own({ action: 'task.save', task: { type: 'link', title: 'Visit', reward: '1' } }))).toMatch(/needs a link/);
    expect(await fails(own({ action: 'task.save', task: { type: 'link', title: 'Visit', url: 'http://x.y', reward: '1' } }))).toMatch(/https/);
    expect(await fails(own({ action: 'task.save', task: { type: 'link', title: 'Visit', url: 'https://x.y', reward: '9999999' } }))).toMatch(/reward/);
    const { id } = await own({ action: 'task.save', task: { type: 'link', title: 'Visit hatch.tg', url: 'https://hatch.tg', reward: '1' } });
    await own({ action: 'task.save', task: { id, type: 'link', title: 'Visit hatch.tg!', url: 'https://hatch.tg', reward: '2' } });
    const t = (await own({ action: 'tasks.get' })).custom[0];
    expect(t).toMatchObject({ title: 'Visit hatch.tg!', reward: (2n * E).toString() });
  });
});

describe('squads', () => {
  it('lists, renames, refuses a taken name, deletes and frees the members', async () => {
    await db.insert(squads).values([{ name: 'Alpha', nameKey: 'alpha', ownerId: 1, createdAt: T0 }, { name: 'Beta', nameKey: 'beta', ownerId: 2, createdAt: T0 }]).run();
    await db.insert(users).values([{ tgId: 1, createdAt: T0, squad: 1 }, { tgId: 2, createdAt: T0, squad: 2 }]).run();
    let r = await own({ action: 'squads.get', q: 'alp' });
    expect(r.total).toBe(2);
    expect(r.found.map((s) => s.name)).toEqual(['Alpha']);
    expect(await fails(own({ action: 'squad.edit', id: 1, name: 'Beta' }))).toBe('name-taken');
    await own({ action: 'squad.edit', id: 1, name: 'Alpha Team', link: 'https://t.me/alphateam' });
    r = await own({ action: 'squads.get', q: 'alpha team' });
    expect(r.found[0]).toMatchObject({ name: 'Alpha Team', link: 'https://t.me/alphateam', members: 1 });
    await own({ action: 'squad.delete', id: 1 });
    r = await own({ action: 'squads.get' });
    expect(r.total).toBe(1);
    expect(r.inSquads).toBe(1);
  });
});

describe('broadcasts', () => {
  it('sends in steps, never twice, counts blocked players, honours the audience', async () => {
    for (let i = 1; i <= 60; i++) await db.insert(users).values({ tgId: 10_000 + i, createdAt: T0, verified: i <= 10 ? 1 : 0, banned: i === 60 ? 1 : 0 }).run();
    botState.blocked.add(10_005);
    const l = await own({ action: 'broadcast.list' });
    expect(l.sizes).toMatchObject({ all: 59, wallet: 10 });
    expect(await fails(own({ action: 'broadcast.create', text: 'hi', buttonText: 'Open' }))).toMatch(/button/);
    await own({ action: 'broadcast.test', text: '<b>Hi</b>' });
    expect(calls.filter((c) => c.method === 'sendMessage').map((c) => c.args.chat_id)).toEqual([OWNER]);
    calls.length = 0;
    const b = await own({ action: 'broadcast.create', text: '<b>New eggs!</b>', buttonText: 'Open', buttonUrl: 'https://t.me/hatchapp/app', audience: 'all' });
    expect(b.total).toBe(59);
    let row = await own({ action: 'broadcast.step', id: b.id });
    expect(row).toMatchObject({ status: 'running', sent: 24, failed: 1 });
    // a second panel stepping at the same moment would wait for the lock — here the lock is free again, so it goes on
    while (row.status !== 'done') row = await own({ action: 'broadcast.step', id: b.id });
    expect(row).toMatchObject({ status: 'done', sent: 58, failed: 1 });
    const to = calls.filter((c) => c.method === 'sendMessage').map((c) => c.args.chat_id);
    expect(new Set(to).size).toBe(to.length);
    expect(to).not.toContain(10_060);
    expect(calls.find((c) => c.method === 'sendMessage').args.reply_markup.inline_keyboard[0][0]).toEqual({ text: 'Open', url: 'https://t.me/hatchapp/app' });
    // done stays done
    expect((await own({ action: 'broadcast.step', id: b.id })).sent).toBe(58);
  });
  it('a paused broadcast does not send', async () => {
    for (let i = 1; i <= 30; i++) await db.insert(users).values({ tgId: 20_000 + i, createdAt: T0 }).run();
    const b = await own({ action: 'broadcast.create', text: 'x', audience: 'all' });
    await own({ action: 'broadcast.pause', id: b.id, paused: true });
    calls.length = 0;
    const row = await own({ action: 'broadcast.step', id: b.id });
    expect(row.status).toBe('paused');
    expect(calls.filter((c) => c.method === 'sendMessage')).toHaveLength(0);
  });
});

describe('stats and the SFT-Jetton certificate', () => {
  it('stats: active players, supply against the cap, by kind', async () => {
    await play(3001); await play(3002);
    const s = await own({ action: 'stats.full' });
    expect(s).toMatchObject({ users: 2, dau: 2, issued: (2n * E).toString(), cap: (1_000_000_000n * E).toString() });
    expect(s.byKind[0]).toMatchObject({ kind: 'post', n: 2 });
    expect(s.top).toHaveLength(2);
  });
  it('stores a certificate only if the cold key really signed it for this minter', async () => {
    const cold = keyPairFromSeed(Buffer.alloc(32, 3));
    const hot = keyPairFromSeed(Buffer.alloc(32, 4));
    const minter = '0:' + 'ab'.repeat(32);
    expect(await fails(own({ action: 'cert.set', cert: {} }))).toBe('no-minter');
    await own({ action: 'multi.set', minter });
    const until = T0 + 30 * 86400;
    const hash = beginCell().storeBuffer(hot.publicKey).storeUint(until, 32).storeAddress(Address.parseRaw(minter)).endCell().hash();
    const cert = { signerKey: hot.publicKey.toString('hex'), validUntil: until, signature: sign(hash, cold.secretKey).toString('hex') };
    expect(await fails(own({ action: 'cert.set', cert, certKey: hot.publicKey.toString('hex') }))).toBe('bad-signature');
    expect(await fails(own({ action: 'cert.set', cert: { ...cert, validUntil: T0 - 1 }, certKey: cold.publicKey.toString('hex') }))).toBe('cert-expired');
    expect((await own({ action: 'cert.set', cert, certKey: cold.publicKey.toString('hex') })).ok).toBe(true);
    const ov = await own({ action: 'overview' });
    expect(ov.multi).toMatchObject({ minter, cert: { signerKey: cert.signerKey, validUntil: until } });
  });
});
