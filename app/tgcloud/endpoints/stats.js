import { computeStats, daily, langs, recentEvents, topPosts } from '../lib/stats.js';
import { issued, kindIssued } from '../lib/ledger.js';

// Live project numbers for the explorer inside Telegram (the public site reads the on-chain beacon instead).
export default async function (input) {
  const now = Math.floor(Date.now() / 1000);
  const [stats, recent, days, top, lg, supply, kinds] = await Promise.all([computeStats(now), recentEvents(30), input?.days ? daily(now, 14) : null, topPosts(5), langs(), issued(), kindIssued()]);
  return { stats, recent, days, top, langs: lg, issued: supply.toString(), kinds };
}
