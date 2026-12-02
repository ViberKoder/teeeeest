import { db, EndpointError } from 'sdk';
import { entitlementFor } from '../lib/snapshot.js';
import { wire } from '../lib/wire.js';

// The newest signed root and the proof for an address (public: the contract re-checks everything it contains).
async function handle(input) {
  const address = String(input?.address ?? '');
  if (!/^0:[0-9a-f]{64}$/.test(address)) throw new EndpointError('invalid-address', { code: 'invalid-address' });
  const e = await entitlementFor(address, Math.floor(Date.now() / 1000));
  if (!e) throw new EndpointError('no-entitlement', { code: 'no-entitlement' });
  return e;
}
void db;

// maps keyed by kind id cannot cross the Serverless boundary as they are (see lib/wire.js)
export default async (input, ctx) => wire(await handle(input, ctx));
