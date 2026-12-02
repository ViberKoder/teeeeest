// The final rules of the game as pure functions (no database), so they can be tested on their own.
//
//  - one egg a day for the Hatch under the Egg post;
//  - an egg sent to a friend pays only when the friend is NEW to Egg (or when it is the one reply egg of a pair that already paid
//    in the other direction); a pair (sender, recipient) can earn only once, ever;
//  - Premium: a Premium sender, or a Premium newcomer, pays the sender `premium` instead of `friend`; a Premium receiver gets
//    `premium` instead of `friend`. Never more than `premium` for one side;
//  - an egg in a channel has as many activations as the channel has subscribers, pays only new players and bursts after a day.

export const DAY = 86400;
export const CHANNEL_EGG_LIFETIME = DAY;

/**
 * Rewards of one friend egg being hatched, or null when it pays nothing.
 * @param {{clickerNew:boolean, isReply:boolean, clickerPremium:boolean, senderPremium:boolean, friend:bigint, premium:bigint}} p
 */
export function friendReward({ clickerNew, isReply, clickerPremium, senderPremium, friend, premium }) {
  if (!clickerNew && !isReply) return null;
  const sender = senderPremium || (clickerNew && clickerPremium) ? premium : friend;
  const clicker = clickerPremium ? premium : friend;
  return { clicker, sender };
}

/** Activations a channel egg gets: the subscribers, bounded by the admin-set maximum, at least one. */
export const channelActivations = (members, max) => Math.max(1, Math.min(Number(members) || 0, max));

/** A channel egg is open until it has no activations left or its day has passed. */
export const dropOpen = (d, now) => !d.burst && d.left > 0 && now < d.expiresAt;

/**
 * A friend egg's hatch under the current rules: ANY player may hatch it. A newcomer (or the one reply egg of a pair) hatches it
 * for free; anyone else hatches it for one egg out of the SENDER's tray (`spends`), so the tray is the sender's limit only for
 * eggs that go to players already in Egg.
 */
export function hatchRule(p) {
  const free = Boolean(p.clickerNew || p.isReply);
  return { ...friendReward({ ...p, isReply: true }), spends: !free };
}
