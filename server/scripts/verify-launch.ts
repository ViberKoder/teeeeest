/**
 * After the deployment: reads the minter ON THE CHAIN and compares it with the plan. Needs no secret.
 *   NETWORK=mainnet [TONCENTER_KEY=…] npm run verify-launch -w @egg/server
 * Exit code 0 only if everything matches.
 */
import { readFileSync } from 'node:fs';
import { Address, Cell } from '@ton/core';
import { TonClient } from '@ton/ton';
import { codeHashes } from '@egg/sdk';

const network = (process.env.NETWORK ?? 'testnet') as 'mainnet' | 'testnet';
const plan = JSON.parse(readFileSync(`.launch/${network}.json`, 'utf8'));
const client = new TonClient({
  endpoint: network === 'testnet' ? 'https://testnet.toncenter.com/api/v2/jsonRPC' : 'https://toncenter.com/api/v2/jsonRPC',
  apiKey: process.env.TONCENTER_KEY,
});
const minter = Address.parse(plan.minterRaw);
let bad = 0;
const check = (name: string, got: unknown, want: unknown) => {
  const ok = String(got) === String(want);
  if (!ok) bad++;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${ok ? '' : `: chain has ${got}, plan says ${want}`}`);
};

async function main() {
  const state = await client.getContractState(minter);
  check('deployed and active', state.state, 'active');
  if (state.state !== 'active') return;
  check('code hash', Cell.fromBoc(Buffer.from(state.code!))[0].hash().toString('hex'), codeHashes.minter);
  const num = (r: { stack: { readBigNumber(): bigint } }) => r.stack.readBigNumber();
  check('max supply', num(await client.runMethod(minter, 'get_max_supply')), plan.maxSupply);
  check('publisher key', num(await client.runMethod(minter, 'get_publisher_key')).toString(16).padStart(64, '0'), plan.publisherKey);
  const l = (await client.runMethod(minter, 'get_limits')).stack;
  const [maxGrowth, period, , , , walletDaily, walletBurst, launchAt, frozen] = Array.from({ length: 9 }, () => l.readBigNumber());
  check('growth cap', maxGrowth, plan.maxGrowth);
  check('growth period', period, plan.periodSeconds);
  check('wallet daily cap', walletDaily, plan.walletDaily);
  check('wallet burst cap', walletBurst, plan.walletBurst);
  check('launch time', launchAt, plan.launchAt);
  check('key frozen', frozen, 0);
  const j = (await client.runMethod(minter, 'get_jetton_data')).stack;
  const total = j.readBigNumber(); j.readBigNumber();
  const adminCell = j.readAddressOpt();
  check('admin', adminCell?.toRawString(), Address.parse(plan.admin).toRawString());
  console.log(`INFO total supply on chain: ${total} units`);
  console.log(bad ? `\n${bad} check(s) FAILED: do not put this minter into the bot.` : '\nAll checks passed: this is the minter the plan describes. Next: set-network, then push the bot.');
}
main().then(() => process.exit(bad ? 1 : 0)).catch((e) => { console.error(e); process.exit(1); });
