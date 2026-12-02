import { fetch } from 'sdk';
import { TONCENTER } from './config.js';
import * as keys from './publisherkey.js';

const TONCENTER_KEY = keys.TONCENTER_KEY;
// optional: a tonapi.io key (publisherkey.js `TONAPI_KEY`). Without one the free anonymous limit (about 1 request/s) applies: fine for a test, not for a launch.
const TONAPI_HEADERS = keys.TONAPI_KEY ? { Authorization: `Bearer ${keys.TONAPI_KEY}` } : {};
const tonapi = (url) => fetch(url, { headers: TONAPI_HEADERS });

async function post(method, body) {
  const r = await fetch(`${TONCENTER}/${method}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-API-Key': TONCENTER_KEY }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => null);
  if (!j || !j.ok) throw new Error(`toncenter ${method}: ${r.status} ${j?.error ?? ''}`);
  return j.result;
}

// Getters go through tonapi.io and sending through toncenter: two providers, so neither free rate limit is hit
// (the runtime has no timers to wait with).
const TONAPI = TONCENTER.includes('testnet') ? 'https://testnet.tonapi.io/v2' : 'https://tonapi.io/v2';

/** Runs a getter; null when the contract answers with an error (unknown epoch, not deployed…). */
async function get(address, method, args = []) {
  const q = args.length ? `?${args.map((a) => `args=${a}`).join('&')}` : '';
  const r = await tonapi(`${TONAPI}/blockchain/accounts/${address}/methods/${method}${q}`);
  if (r.status === 429 || r.status >= 500) throw new Error(`tonapi ${method}: ${r.status}`);
  const j = await r.json().catch(() => null);
  return j && j.exit_code === 0 ? j.stack : null;
}
const num = (x) => BigInt(x.num);

export async function seqnoOf(wallet) {
  const s = await get(wallet, 'seqno');
  return s ? Number(num(s[0])) : null;
}

export async function sendBoc(base64) {
  await post('sendBoc', { boc: base64 });
}

/** the key a deployed WalletTg currently answers to (hex), or null when it is not deployed */
export async function publicKeyOf(wallet) {
  const s = await get(wallet, 'get_public_key');
  return s ? num(s[0]).toString(16).padStart(64, '0') : null;
}

export async function balanceOf(address) {
  const r = await tonapi(`${TONAPI}/accounts/${address}`);
  if (r.status === 404) return 0n;
  if (!r.ok) throw new Error(`tonapi account ${r.status}`);
  return BigInt((await r.json()).balance ?? 0);
}

/** the minter's growth brake: how much more may be promised right now */
export async function limitsOf(minter) {
  const s = await get(minter, 'get_limits');
  if (!s) throw new Error('minter is not reachable');
  const [maxGrowth, periodSeconds, windowStart, windowGrowth, maxTotal, walletDaily, walletBurst, launchAt, frozen] = s.map(num);
  return {
    maxGrowth, periodSeconds: Number(periodSeconds), windowStart: Number(windowStart), windowGrowth, maxTotal,
    walletDaily, walletBurst, launchAt: Number(launchAt), frozen: (frozen ?? 0n) !== 0n,
  };
}

/** the signing key a token contract trusts (hex) */
export async function publisherKeyOf(minter) {
  const s = await get(minter, 'get_publisher_key');
  if (!s) throw new Error('not a token contract');
  return num(s[0]).toString(16).padStart(64, '0');
}

/** The EGG a wallet holds on-chain (jetton units), 0n when it has no jetton wallet yet. Used to verify the "first claim" task. */
export async function jettonBalanceOf(address, minter) {
  const r = await tonapi(`${TONAPI}/accounts/${address}/jettons/${minter}`);
  if (r.status === 404) return 0n;
  if (!r.ok) throw new Error(`tonapi jetton ${r.status}`);
  return BigInt((await r.json()).balance ?? 0);
}

/** True once the wallet has sent EGG to another address (the "first transfer" task). Looks at the wallet's recent jetton history. */
export async function hasSentJetton(address, minter) {
  const r = await tonapi(`${TONAPI}/accounts/${address}/jettons/${minter}/history?limit=50`);
  if (r.status === 404) return false;
  if (!r.ok) throw new Error(`tonapi history ${r.status}`);
  const events = (await r.json()).events ?? [];
  const me = address.toLowerCase();
  return events.some((e) => (e.actions ?? []).some((a) => {
    const t = a.JettonTransfer;
    if (!t) return false;
    const from = String(t.sender?.address ?? '').toLowerCase();
    const to = String(t.recipient?.address ?? '').toLowerCase();
    return from === me && to && to !== me;
  }));
}
