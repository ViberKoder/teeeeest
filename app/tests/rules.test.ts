import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JS module shared with the bot
import { channelActivations, dropOpen, friendReward, CHANNEL_EGG_LIFETIME } from '../tgcloud/lib/rules.js';

const E = 1_000_000_000n;
const base = { friend: E, premium: 3n * E, clickerPremium: false, senderPremium: false, clickerNew: true, isReply: false };

describe('friend egg rules', () => {
  it('pays 1 + 1 for a new friend', () => {
    expect(friendReward(base)).toEqual({ clicker: E, sender: E });
  });
  it('pays nothing for a friend who is already in Egg', () => {
    expect(friendReward({ ...base, clickerNew: false })).toBeNull();
  });
  it('pays the reply egg of a pair even if the friend is not new', () => {
    expect(friendReward({ ...base, clickerNew: false, isReply: true })).toEqual({ clicker: E, sender: E });
  });
  it('a Premium sender gets 3', () => {
    expect(friendReward({ ...base, senderPremium: true })).toEqual({ clicker: E, sender: 3n * E });
  });
  it('a Premium newcomer pays the sender 3 and gets 3 themselves', () => {
    expect(friendReward({ ...base, clickerPremium: true })).toEqual({ clicker: 3n * E, sender: 3n * E });
  });
  it('Premium never stacks beyond 3', () => {
    expect(friendReward({ ...base, clickerPremium: true, senderPremium: true })).toEqual({ clicker: 3n * E, sender: 3n * E });
  });
  it('a Premium friend replying (not new) gets 3 and the sender 1', () => {
    expect(friendReward({ ...base, clickerNew: false, isReply: true, clickerPremium: true })).toEqual({ clicker: 3n * E, sender: E });
  });
});

describe('channel egg rules', () => {
  it('has one activation per subscriber, bounded by the maximum', () => {
    expect(channelActivations(500_000, 1_000_000)).toBe(500_000);
    expect(channelActivations(5_000_000, 1_000_000)).toBe(1_000_000);
    expect(channelActivations(0, 1_000_000)).toBe(1);
  });
  it('bursts after 24 hours or when used up', () => {
    const d = { burst: 0, left: 5, expiresAt: 1000 + CHANNEL_EGG_LIFETIME };
    expect(dropOpen(d, 1000)).toBe(true);
    expect(dropOpen(d, 1000 + CHANNEL_EGG_LIFETIME)).toBe(false);
    expect(dropOpen({ ...d, left: 0 }, 1000)).toBe(false);
    expect(dropOpen({ ...d, burst: 1 }, 1000)).toBe(false);
  });
});

// @ts-expect-error plain JS
import { hatchRule } from '../tgcloud/lib/rules.js';
describe('hatch rule', () => {
  const E = 1_000_000_000n;
  const base = { clickerNew: true, isReply: false, clickerPremium: false, senderPremium: false, friend: E, premium: 3n * E };
  it('a newcomer or a reply egg is free; anyone else spends one of the sender\'s tray eggs', () => {
    expect(hatchRule(base)).toEqual({ clicker: E, sender: E, spends: false });
    expect(hatchRule({ ...base, clickerNew: false, isReply: true })).toEqual({ clicker: E, sender: E, spends: false });
    expect(hatchRule({ ...base, clickerNew: false })).toEqual({ clicker: E, sender: E, spends: true });
    expect(hatchRule({ ...base, clickerNew: false, clickerPremium: true })).toEqual({ clicker: 3n * E, sender: E, spends: true });
  });
});
