// @ts-nocheck
// Local stand-in for Telegram Serverless' `sdk`: a real SQLite database (node:sqlite) behind drizzle, and a recording Bot API.
import { createRequire } from 'node:module';
const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite') as typeof import('node:sqlite');
import { drizzle } from 'drizzle-orm/sqlite-proxy';
import { getTableConfig } from 'drizzle-orm/sqlite-core';
import * as schema from '../../tgcloud/schema.js';

export class EndpointError extends Error {
  constructor(message: string, public data?: unknown) { super(message); }
}

let raw = new DatabaseSync(':memory:');

const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);
const named = (st: any, params: any[], all: boolean) => {
  st.setReadBigInts(true);
  const fix = (r: any) => r && Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'bigint' && v >= -MAX_SAFE && v <= MAX_SAFE ? Number(v) : v]));
  return all ? st.all(...params).map(fix) : fix(st.get(...params));
};
const base: any = drizzle(async (sqlText, params, method) => {
  const st = raw.prepare(sqlText);
  const p = params as never[];
  st.setReturnArrays(true);
  st.setReadBigInts(true); // SUM/issued reach 1e18, above Number's exact range
  const fix = (v: unknown): unknown => (typeof v === 'bigint' && v >= -MAX_SAFE && v <= MAX_SAFE ? Number(v) : v);
  const fixRow = (r: any) => (Array.isArray(r) ? r.map(fix) : r);
  // Serverless' `.returning().run()` hands back the rows; so does this
  if (method === 'run') return /\breturning\b/i.test(sqlText) ? ((st.setReturnArrays(false), st.all(...p).map((r) => Object.fromEntries(Object.entries(r as object).map(([k, v]) => [k, fix(v)])))) as never) : ((st.setReturnArrays(false), st.run(...p)) as never);
  if (method === 'get') return { rows: fixRow(st.get(...p)) as never };
  return { rows: st.all(...p).map(fixRow) as unknown[][] };
});

/** Raw SQL (`db.get(sql`...`)`, `db.all`, `db.run`) returns rows by column name, like Serverless does. */
const rawQuery = (q: any) => base.dialect.sqlToQuery(q) as { sql: string; params: any[] };
export const db: any = new Proxy(base, {
  get(t, k, r) {
    if (k === 'get') return async (q: any) => { const { sql: s, params } = rawQuery(q); return named(raw.prepare(s), params, false) as any; };
    if (k === 'all') return async (q: any) => { const { sql: s, params } = rawQuery(q); return named(raw.prepare(s), params, true) as any; };
    if (k === 'run') return async (q: any) => { const { sql: s, params } = rawQuery(q); raw.prepare(s).run(...params); return []; };
    const v = Reflect.get(t, k, t);
    return typeof v === 'function' ? v.bind(t) : v;
  },
});

/** Fresh empty database with the real schema (tables, unique and plain indexes). */
export function resetDb() {
  raw = new DatabaseSync(':memory:');
  for (const t of Object.values(schema) as unknown[]) {
    let cfg;
    try { cfg = getTableConfig(t as never); } catch { continue; }
    const cols = cfg.columns.map((c) => {
      const type = c.getSQLType().toUpperCase();
      let s = `"${c.name}" ${type}`;
      if (c.primary) s += ' PRIMARY KEY' + ((c as never as { autoIncrement?: boolean }).autoIncrement ? ' AUTOINCREMENT' : '');
      if (c.notNull && !c.primary) s += ' NOT NULL';
      if (c.hasDefault && c.default !== undefined && typeof c.default !== 'object') s += ` DEFAULT ${typeof c.default === 'string' ? `'${c.default}'` : c.default}`;
      if (c.isUnique) s += ' UNIQUE';
      return s;
    });
    raw.exec(`CREATE TABLE "${cfg.name}" (${cols.join(', ')})`);
    for (const i of cfg.indexes) {
      const ic = i.config;
      raw.exec(`CREATE ${ic.unique ? 'UNIQUE ' : ''}INDEX "${ic.name}" ON "${cfg.name}" (${ic.columns.map((c) => `"${(c as { name: string }).name}"`).join(', ')})`);
    }
  }
}
resetDb();

/** A Bot API that records every call and answers like Telegram would. */
export const calls: { method: string; args: any }[] = [];
export const botState: any = { memberCount: 1000, members: {}, blocked: new Set(), stickerSet: null };
export const BOT_ID = 4242;
export const api: Record<string, (a?: any) => Promise<any>> = new Proxy({}, {
  get: (_t, method: string) => async (args: any) => {
    calls.push({ method, args });
    if (method === 'getChatMemberCount') return botState.memberCount;
    if (method === 'getMe') return { id: BOT_ID, is_bot: true, username: 'hatchapp' };
    if (method === 'getChatMember') return { status: botState.members[`${args.chat_id}:${args.user_id}`] ?? 'left', user: { id: args.user_id } };
    if (method === 'getCustomEmojiStickers') return args.custom_emoji_ids.map((id: string) => ({ custom_emoji_id: id, emoji: '🥚', is_animated: true }));
    if (method === 'sendMessage' && botState.blocked.has(Number(args?.chat_id))) throw new Error('Forbidden: bot was blocked by the user');
    if (method === 'getStickerSet') { if (!botState.stickerSet) throw new Error('STICKERSET_INVALID'); return botState.stickerSet; }
    if (method === 'savePreparedInlineMessage') return { id: `prep${calls.length}`, expiration_date: 0 };
    if (method === 'sendPhoto' || method === 'sendMessage' || method === 'forwardMessage') return { message_id: 1000 + calls.length, chat: { id: args?.chat_id } };
    return true;
  },
}) as never;

/** No network in tests: the beacon and chain reads fail fast, exactly like an unreachable node. */
export const fetch = async () => { throw new Error('offline in tests'); };
