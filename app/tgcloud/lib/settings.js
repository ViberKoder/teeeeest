// Admin-editable numbers. Defaults live here; the panel stores overrides in the `settings` table, validated against SPEC.
import { db } from 'sdk';
import { eq } from 'sdk/db';
import { admins, adminLog, settings } from '../schema.js';
import { ADMINS, EGG, MINTER } from './config.js';
import { toKindUnits } from './ledger.js';

/** key -> { label, unit, min, max, def, hint }: everything the panel may change, and the range it may change to. */
export const SPEC = {
  reward_post: { label: 'Daily egg under the channel post', unit: 'EGG', min: 0, max: 100, def: '1', group: 'Rewards' },
  reward_friend: { label: 'Egg to a friend (each side, new friend or reply)', unit: 'EGG', min: 0, max: 100, def: '1', group: 'Rewards' },
  reward_premium: { label: 'Same reward when Telegram Premium is involved', unit: 'EGG', min: 0, max: 100, def: '3', group: 'Rewards', hint: 'Premium sender, or a Premium newcomer: the sender gets this instead of the normal reward. Never stacks.' },
  reward_task_claim: { label: 'Task: first claim on-chain', unit: 'EGG', min: 0, max: 1000, def: '5', group: 'Tasks' },
  reward_task_transfer: { label: 'Task: first transfer to a friend', unit: 'EGG', min: 0, max: 1000, def: '5', group: 'Tasks' },
  reward_forward: { label: 'Forward of the Egg post to a chat with the bot', unit: 'EGG', min: 0, max: 100, def: '1', group: 'Rewards' },
  reward_task_friend: { label: 'Task: your first paid friend egg', unit: 'EGG', min: 0, max: 1000, def: '3', group: 'Tasks' },
  reward_task_friends3: { label: 'Task: three friends joined through your eggs', unit: 'EGG', min: 0, max: 1000, def: '10', group: 'Tasks' },
  reward_task_squad: { label: 'Task: join a squad (after your first hatch)', unit: 'EGG', min: 0, max: 1000, def: '3', group: 'Tasks' },
  reward_task_premium: { label: 'Task: Telegram Premium bonus, once', unit: 'EGG', min: 0, max: 1000, def: '10', group: 'Tasks' },
  reward_task_streak7: { label: 'Task: hatch under the post on 7 different days', unit: 'EGG', min: 0, max: 1000, def: '10', group: 'Tasks' },
  reward_task_channel: { label: 'Task: your first channel egg that brought a player', unit: 'EGG', min: 0, max: 1000, def: '5', group: 'Tasks' },
  squad_prize_1: { label: 'Squad of the week: 1st place, to each member who played', unit: 'EGG', min: 0, max: 1000, def: '50', group: 'Squads' },
  squad_prize_2: { label: 'Squad of the week: 2nd place', unit: 'EGG', min: 0, max: 1000, def: '25', group: 'Squads' },
  squad_prize_3: { label: 'Squad of the week: 3rd place', unit: 'EGG', min: 0, max: 1000, def: '10', group: 'Squads' },
  channel_fallback: { label: 'Activations of a channel egg when the bot is not an admin there', unit: 'times', min: 1, max: 100000, def: '100', integer: true, group: 'Channel eggs' },
  channel_max: { label: 'Most activations one channel egg can have', unit: 'times', min: 1, max: 10000000, def: '1000000', integer: true, group: 'Channel eggs' },
  channel_sender_daily: { label: 'Most a sender earns per day from channel eggs', unit: 'EGG', min: 1, max: 10000000, def: '5000', group: 'Channel eggs', hint: 'anti-abuse: new accounts brought by one sender in one day' },
  gas_amount: { label: 'First network fee paid by the bot', unit: 'TON', min: 0, max: 1, def: '0.1', group: 'Bot-paid fees (switched off: players pay their own)' },
  gas_min_earned: { label: 'Earned before the bot pays the fee', unit: 'EGG', min: 0, max: 1000, def: '3', group: 'Bot-paid fees (switched off: players pay their own)' },
  gas_daily_budget: { label: 'Accounts helped per day', unit: 'accounts', min: 0, max: 100000, def: '50', integer: true, group: 'Bot-paid fees (switched off: players pay their own)' },
  // ---- egg kinds: golden, diamond and Cocoon eggs pay their OWN token (a kind of the Egg SFT-Jetton), not EGG. How often each
  //      drops, its emoji and how much one hatch pays are set in Admin → Eggs (table egg_kinds, lib/kinds.js) ----
  cap_golden: { label: 'Golden egg: total supply cap', unit: 'GOLD', min: 0, max: 1000000000, def: '10000000', group: 'Egg kinds', hint: 'Keep equal to maxSupply of kind 2 in the SFT minter.' },
  cap_diamond: { label: 'Diamond egg: total supply cap', unit: 'DIAMOND', min: 0, max: 1000000000, def: '1000000', group: 'Egg kinds', hint: 'Keep equal to maxSupply of kind 3 in the SFT minter.' },
  cap_cocoon: { label: 'Cocoon egg: total supply cap', unit: 'COCOON', min: 0, max: 1000000000, def: '1000000', integer: true, group: 'Egg kinds', hint: 'Keep equal to maxSupply of kind 4 in the SFT minter.' },
  // ---- the tray: eggs drop in on a timer, the kind is random ----
  tray_every: { label: 'A new egg drops every', unit: 'seconds', min: 60, max: 604800, def: '10800', integer: true, group: 'Egg drops' },
  tray_max: { label: 'Tray slots', unit: 'eggs', min: 1, max: 50, def: '5', integer: true, group: 'Egg drops', hint: 'While the tray is full the timer waits.' },
  tray_start: { label: 'Eggs a new player starts with', unit: 'eggs', min: 0, max: 50, def: '3', integer: true, group: 'Egg drops' },
  egg_unlimited: { label: 'Hatches by players already in Egg are free (1 = yes, 0 = each costs the sender one tray egg)', unit: '', min: 0, max: 1, def: '0', integer: true, group: 'Egg drops', hint: 'Eggs hatched by newcomers never cost a tray egg.' },
  egg_return_after: { label: 'An unhatched egg flies back to the tray after', unit: 'seconds', min: 600, max: 2592000, def: '86400', integer: true, group: 'Egg drops' },
  hide_names: { label: 'Hide players’ real names and @usernames (1 = show aliases like Player #123456, 0 = show them)', unit: '', min: 0, max: 1, def: '1', integer: true, group: 'Privacy', hint: 'Leaderboards, squads and “who hatched your egg”. The API answers carry the alias too.' },
  beacon_every: { label: 'Public stats beacon, at most every', unit: 'seconds', min: 30, max: 86400, def: '60', integer: true, group: 'Public stats' },
};

/** "1.5" -> 1500000000n (exact, 9 decimals) */
export const toUnits = (v) => {
  const [w, f = ''] = String(v).split('.');
  return BigInt(w || '0') * EGG + BigInt((f + '000000000').slice(0, 9));
};

export function validate(key, raw) {
  const sp = SPEC[key];
  if (!sp) throw new Error('unknown setting');
  const v = String(raw).trim();
  if (!/^\d+(\.\d{1,9})?$/.test(v) || (sp.integer && v.includes('.'))) throw new Error(`${sp.label}: enter a number`);
  const n = Number(v);
  if (n < sp.min || n > sp.max) throw new Error(`${sp.label}: between ${sp.min} and ${sp.max}`);
  return v;
}

let cache = null;
/** All settings as typed values (BigInt units for EGG amounts). Cached for a few seconds. */
export async function getSettings() {
  if (cache && Date.now() - cache.at < 3000) return cache.v;
  const rows = await db.select().from(settings).all();
  const raw = { minter: MINTER };
  for (const k of Object.keys(SPEC)) raw[k] = SPEC[k].def;
  for (const r of rows) if (r.key === 'minter' || SPEC[r.key]) raw[r.key] = r.value;
  const v = {
    raw,
    minter: raw.minter,
    reward: { post: toUnits(raw.reward_post), friend: toUnits(raw.reward_friend), premium: toUnits(raw.reward_premium), taskClaim: toUnits(raw.reward_task_claim), taskTransfer: toUnits(raw.reward_task_transfer), forward: toUnits(raw.reward_forward) },
    tasks: { claim: toUnits(raw.reward_task_claim), transfer: toUnits(raw.reward_task_transfer), friend: toUnits(raw.reward_task_friend), friends3: toUnits(raw.reward_task_friends3), squad: toUnits(raw.reward_task_squad), premium: toUnits(raw.reward_task_premium), streak7: toUnits(raw.reward_task_streak7), channel: toUnits(raw.reward_task_channel) },
    squadPrize: [toUnits(raw.squad_prize_1), toUnits(raw.squad_prize_2), toUnits(raw.squad_prize_3)],
    channelFallback: Number(raw.channel_fallback),
    channelMax: Number(raw.channel_max),
    channelSenderDaily: toUnits(raw.channel_sender_daily),
    gasAmount: toUnits(raw.gas_amount),
    gasMinEarned: toUnits(raw.gas_min_earned),
    gasDailyBudget: Number(raw.gas_daily_budget),
    beaconEvery: Number(raw.beacon_every),
    hideNames: raw.hide_names === '1',
    // egg kinds: supply caps in each kind's units
    kindCap: { golden: toKindUnits(raw.cap_golden, 2), diamond: toKindUnits(raw.cap_diamond, 3), cocoon: toKindUnits(raw.cap_cocoon, 4) },
    tray: { every: Number(raw.tray_every), max: Number(raw.tray_max), start: Number(raw.tray_start), unlimited: raw.egg_unlimited === '1', returnAfter: Number(raw.egg_return_after) },
  };
  cache = { at: Date.now(), v };
  return v;
}

export async function setSetting(key, value, now) {
  await db.insert(settings).values({ key, value, updatedAt: now }).onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: now } }).run();
  cache = null;
}
/** Forgets the cached settings (tests, and right after a bulk change). */
export const clearSettingsCache = () => { cache = null; };
export const activeMinter = async () => (await getSettings()).minter;

// ---- admins ----
export async function adminIds() {
  const rows = await db.select().from(admins).all();
  return new Set([...ADMINS, ...rows.map((r) => r.tgId)]);
}
export const isAdminId = async (id) => (await adminIds()).has(Number(id));

export async function logAdmin(tgId, action, detail, now) {
  await db.insert(adminLog).values({ tgId, action, detail: String(detail ?? '').slice(0, 400), ts: now }).run();
}
void eq;
