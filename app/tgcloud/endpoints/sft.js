import { db, EndpointError } from 'sdk';
import { eq } from 'sdk/db';
import { users } from '../schema.js';
import { ensureUser, KIND_DECIMALS, kindBalances } from '../lib/ledger.js';
import { KIND_BY_ID, KIND_META } from '../lib/kinds.js';
import { lockWallet, SFT_KINDS, sftClaimFor, sftConfig } from '../lib/sft.js';
import { wire } from '../lib/wire.js';

// The SFT (rare eggs as on-chain tokens) for the player's own wallet.
//   { action: 'state' }  the minter, the kinds, what the ledger owes and the claim payload for the linked wallet
// The payload is a proof plus a voucher the contract re-checks in full; it is handed out only for the caller's own verified wallet,
// and from then on that wallet is the account's wallet for good.
async function handle(input, ctx) {
  const id = ctx.initData.user.id;
  const now = Math.floor(Date.now() / 1000);
  const action = String(input?.action ?? 'state');
  if (action !== 'state') throw new EndpointError('bad-request', { code: 'bad-request' });
  await ensureUser(id, now);
  const u = await db.select().from(users).where(eq(users.tgId, id)).get();
  const cfg = await sftConfig(now);
  const owed = await kindBalances(id);
  const kinds = SFT_KINDS.map((k) => {
    const key = KIND_BY_ID[k];
    return { id: k, key, name: KIND_META[key].name, emoji: KIND_META[key].emoji, decimals: KIND_DECIMALS[k], earned: owed[k] ?? '0' };
  });
  const address = u.verified ? u.address : null;
  let claim = null;
  if (address && cfg.minter) {
    claim = await sftClaimFor(address, now).catch(() => null);
    if (claim && !u.locked) await lockWallet(id);
  }
  return { minter: cfg.minter, certKey: cfg.certKey, ready: cfg.ready, reason: cfg.reason, address, kinds, claim };
}

// maps keyed by kind id cannot cross the Serverless boundary as they are (see lib/wire.js)
export default async (input, ctx) => wire(await handle(input, ctx));
