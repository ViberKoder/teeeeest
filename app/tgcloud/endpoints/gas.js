import { db, EndpointError } from 'sdk';
import { and, eq, gte, sql } from 'sdk/db';
import { users } from '../schema.js';
import { balanceOf } from '../lib/ledger.js';
import { balanceOf as tonBalance } from '../lib/chain.js';
import { fundWallet } from '../lib/funder.js';
import { getSettings } from '../lib/settings.js';
import { wire } from '../lib/wire.js';

// The bot no longer pays anyone's network fee (owner's decision): every player pays their own, from TON in their wallet.
async function handle() {
  throw new EndpointError('disabled', { code: 'disabled' });
}
void db; void and; void eq; void gte; void users; void balanceOf; void tonBalance; void fundWallet; void getSettings;
void sql;

// maps keyed by kind id cannot cross the Serverless boundary as they are (see lib/wire.js)
export default async (input, ctx) => wire(await handle(input, ctx));
