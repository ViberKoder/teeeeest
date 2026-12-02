// @ts-nocheck
// What the Mini App receives from an endpoint: Telegram Serverless refuses objects with numeric keys, so the result must have none
// (lib/wire.js), and the app's callers put them back (unwire).
import { expect } from 'vitest';
import { unwire } from '../tgcloud/lib/wire.js';

export async function boundary<T>(p: Promise<T>): Promise<T> {
  const raw = await p;
  expect(JSON.stringify(raw) ?? '').not.toMatch(/"\d+":/);
  return unwire(raw);
}
