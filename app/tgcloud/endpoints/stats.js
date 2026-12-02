import { computeStats, daily, langs, recentEvents, topPosts } from '../lib/stats.js';
import { issued, kindIssued } from '../lib/ledger.js';
import { wire } from '../lib/wire.js';

// Live project numbers for the explorer inside Telegram (the public site reads the on-chain beacon instead).
async function handle(input) {
  const now = Math.floor(Date.now() / 1000);
  const [stats, recent, days, top, lg, supply, kinds] = await Promise.all([computeStats(now), recentEvents(30), input?.days ? daily(now, 14) : null, topPosts(5), langs(), issued(), kindIssued()]);
  return { stats, recent, days, top, langs: lg, issued: supply.toString(), kinds };
}

// maps keyed by kind id cannot cross the Serverless boundary as they are (see lib/wire.js)
export default async (input, ctx) => wire(await handle(input, ctx));
