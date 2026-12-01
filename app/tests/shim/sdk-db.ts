// @ts-nocheck
// Local stand-in for Telegram Serverless' `sdk/db`: plain drizzle (SQLite) helpers, so the bot's real modules run under vitest.
export * from 'drizzle-orm';
export { sqliteTable as table, integer, text, index, uniqueIndex } from 'drizzle-orm/sqlite-core';
