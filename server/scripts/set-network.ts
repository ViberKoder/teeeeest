/**
 * Points the bot's config at a verified minter: rewrites NETWORK, TONCENTER, MINTER (and VAULT when given) in app/tgcloud/lib/config.js
 * and prints the build variables for the wallet app. Public values only.
 *   NETWORK=mainnet VAULT=0:… npm run set-network -w @egg/server
 */
import { readFileSync, writeFileSync } from 'node:fs';

const network = (process.env.NETWORK ?? 'testnet') as 'mainnet' | 'testnet';
const plan = JSON.parse(readFileSync(`.launch/${network}.json`, 'utf8'));
const path = process.env.CONFIG ?? '../app/tgcloud/lib/config.js';
let s = readFileSync(path, 'utf8');
const set = (re: RegExp, line: string) => {
  if (!re.test(s)) throw new Error(`config.js: could not find ${re}`);
  s = s.replace(re, line);
};
set(/^export const NETWORK = .*$/m, `export const NETWORK = '${network}';`);
set(/^export const TONCENTER = .*$/m, `export const TONCENTER = '${network === 'testnet' ? 'https://testnet.toncenter.com/api/v2' : 'https://toncenter.com/api/v2'}';`);
set(/^export const MINTER = .*$/m, `export const MINTER = '${plan.minterRaw}';`);
if (process.env.VAULT) {
  if (!/^0:[0-9a-f]{64}$/.test(process.env.VAULT)) throw new Error('VAULT must be a raw address 0:<64 hex>');
  set(/^export const VAULT = .*$/m, `export const VAULT = '${process.env.VAULT}';`);
}
writeFileSync(path, s);
console.log(`${path} now points at the ${network} minter ${plan.minter}`);
console.log(`\nBuild the app with:\n  VITE_NETWORK=${network} VITE_JETTON_MASTER=${plan.minterRaw} VITE_TONCENTER_KEY=<key> npm run deploy -w @egg/app`);
