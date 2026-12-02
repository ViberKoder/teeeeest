// @ts-nocheck
// Avatars and names in lists: the Mini App's init data is remembered and shown instead of "Player 1234".
import { beforeEach, describe, expect, it } from 'vitest';
import { db, resetDb } from 'sdk';
import { sql } from 'sdk/db';
import eggsRaw from '../tgcloud/endpoints/eggs.js';
import { boundary } from './boundary';
import { leaderboard, squadMembers } from '../tgcloud/lib/squads.js';
import { credit } from '../tgcloud/lib/ledger.js';
import { clearSettingsCache, setSetting } from '../tgcloud/lib/settings.js';
import { pseudonym } from '../tgcloud/lib/profile.js';

const T0 = Math.floor(Date.UTC(2026, 11, 2, 12) / 1000);
const eggs = (u: any) => boundary(eggsRaw({ action: 'state' }, { initData: { user: u } }));

describe('player profiles', () => {
  beforeEach(() => { resetDb(); clearSettingsCache(); Date.now = () => T0 * 1000; });

  it('stores name and photo from the init data and shows them in the leaderboard', async () => {
    await eggs({ id: 7, first_name: 'Anna', last_name: 'K', photo_url: 'https://t.me/i/userpic/320/abc.svg' });
    const u = await db.get(sql`SELECT name, photo FROM users WHERE tg_id = 7`);
    expect(u).toEqual({ name: 'Anna K', photo: 'https://t.me/i/userpic/320/abc.svg' });
    await credit({ tgId: 7, amount: 5_000_000_000n, kind: 'inline', ref: 'x1', now: T0 });
    // real names are hidden by default: the alias goes out instead
    let top = await leaderboard('all', T0 + 1, 7);
    expect(top[0]).toMatchObject({ id: 7, name: pseudonym(7), photo: 'https://t.me/i/userpic/320/abc.svg' });
    expect(JSON.stringify(top)).not.toContain('Anna');
    await setSetting('hide_names', '0', T0);
    clearSettingsCache();
    top = await leaderboard('all', T0 + 1, 7);
    expect(top[0]).toMatchObject({ id: 7, name: 'Anna K', photo: 'https://t.me/i/userpic/320/abc.svg' });
    void squadMembers;
  });

  it('ignores a photo that is not a plain https URL and updates when it changes', async () => {
    await eggs({ id: 8, first_name: 'Bo', photo_url: 'javascript:alert(1)' });
    expect((await db.get(sql`SELECT photo FROM users WHERE tg_id = 8`)).photo).toBeNull();
    await eggs({ id: 8, first_name: 'Bob', photo_url: 'https://t.me/i/userpic/320/b.svg' });
    expect(await db.get(sql`SELECT name, photo FROM users WHERE tg_id = 8`)).toEqual({ name: 'Bob', photo: 'https://t.me/i/userpic/320/b.svg' });
  });
});
