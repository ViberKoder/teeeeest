/**
 * Prepares the mainnet (or testnet) deployment of the EGG minter WITHOUT any secret: it needs only public values.
 * The owner then signs the deployment with their own wallet app (Tonkeeper etc.) — no mnemonic ever touches this machine.
 *
 *   NETWORK=mainnet ADMIN_ADDRESS=<cold admin wallet> PUBLISHER_KEY=<public key from gen-secrets> \
 *   IMAGE=https://…/egg.png npm run launch-plan -w @egg/server
 *
 * Writes .launch/<network>.json (the plan: parameters, the minter address, the deployment payload). The address depends on every
 * parameter and on `launchAt`, so the plan file is the single source of truth: verify-launch and set-network read it back.
 */
import { Address } from '@ton/core';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { codeHashes, launchPlan } from '@egg/sdk';

const need = (k: string) => {
  const v = process.env[k];
  if (!v) throw new Error(`${k} is required`);
  return v;
};

const network = (process.env.NETWORK ?? 'testnet') as 'mainnet' | 'testnet';
if (network !== 'mainnet' && network !== 'testnet') throw new Error('NETWORK must be mainnet or testnet');
const file = `.launch/${network}.json`;
if (existsSync(file) && process.env.FORCE !== 'yes') {
  console.error(`${file} already exists: a plan fixes the minter address. Delete it (or FORCE=yes) only if nothing was deployed from it.`);
  process.exit(1);
}

const admin = Address.parse(need('ADMIN_ADDRESS'));
const publisherKey = Buffer.from(need('PUBLISHER_KEY'), 'hex');
const p = launchPlan({
  network, admin, publisherKey, image: process.env.IMAGE, name: process.env.NAME, symbol: process.env.SYMBOL, description: process.env.DESCRIPTION,
  launchAt: process.env.LAUNCH_AT ? Number(process.env.LAUNCH_AT) : undefined,
});

mkdirSync('.launch', { recursive: true });
writeFileSync(file, JSON.stringify({
  network, minter: p.addressText, minterRaw: p.address.toRawString(), admin: admin.toString({ testOnly: network === 'testnet' }), publisherKey: publisherKey.toString('hex'),
  launchAt: p.config.launchAt, maxSupply: p.config.maxSupply.toString(), maxGrowth: p.config.maxGrowth!.toString(), periodSeconds: p.config.periodSeconds,
  walletDaily: p.config.walletDaily!.toString(), walletBurst: p.config.walletBurst!.toString(),
  codeHash: codeHashes.minter, deployValueNano: p.deployValue.toString(),
  initBocBase64: p.init.toBoc().toString('base64'), bodyBocBase64: p.body.toBoc().toString('base64'), deeplink: p.deeplink,
  image: process.env.IMAGE ?? null, name: process.env.NAME ?? 'Egg', symbol: process.env.SYMBOL ?? 'EGG', description: process.env.DESCRIPTION ?? null,
}, null, 2));

const E = (v: bigint) => (v / 1_000_000_000n).toLocaleString('en-US');
console.log(`network        : ${network}`);
console.log(`minter address : ${p.addressText}`);
console.log(`admin (cold)   : ${admin.toString({ testOnly: network === 'testnet' })}`);
console.log(`publisher key  : ${publisherKey.toString('hex')}`);
console.log(`max supply     : ${E(p.config.maxSupply)} EGG`);
console.log(`growth cap     : ${E(p.config.maxGrowth!)} EGG per ${p.config.periodSeconds}s  (${E(p.config.maxGrowth! * BigInt(86400 / p.config.periodSeconds!))} per day)`);
console.log(`per-wallet cap : ${E(p.config.walletBurst!)} EGG up front + ${E(p.config.walletDaily!)} EGG per day`);
console.log(`code hash      : ${codeHashes.minter}`);
console.log(`send           : ${Number(p.deployValue) / 1e9} TON with the deployment (the rest stays in the minter)`);
for (const w of p.warnings) console.log(`WARNING        : ${w}`);
console.log(`\nplan saved to ${file} (it holds the deployment link: "deeplink", ${Math.round(p.deeplink.length / 1024)} KB). Two ways to deploy, see docs/MAINNET.md:`);
console.log('  A) open the "deeplink" in the wallet app that pays (no secret leaves your wallet), or');
console.log('  B) fund a throwaway deployer (npm run gen-wallet) and run npm run deploy-minter.');
