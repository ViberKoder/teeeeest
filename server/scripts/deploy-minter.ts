/**
 * Option B: deploys the minter FROM A THROWAWAY DEPLOYER WALLET, exactly as the plan from `launch-plan` describes (same address).
 * The deployer is a fresh wallet (`npm run gen-wallet`) you fund with ~1 TON; it holds nothing afterwards and is NOT the admin.
 * The mnemonic goes into the environment of YOUR machine only — never into a chat, an issue or a file in the repository.
 *
 *   NETWORK=mainnet CONFIRM_MAINNET=yes DEPLOYER_MNEMONIC="…" TONCENTER_KEY=… npm run deploy-minter -w @egg/server
 *
 * (Option A needs no mnemonic at all: open the deeplink of the plan in the wallet app that pays — see docs/MAINNET.md.)
 */
import { Address, Cell, loadStateInit, SendMode, toNano } from '@ton/core';
import { mnemonicToPrivateKey } from '@ton/crypto';
import { internal, TonClient, WalletContractV5R1 } from '@ton/ton';
import { readFileSync } from 'node:fs';

const need = (k: string) => {
  const v = process.env[k];
  if (!v) throw new Error(`${k} is required`);
  return v;
};

async function main() {
  const network = (process.env.NETWORK ?? 'testnet') as 'mainnet' | 'testnet';
  const testnet = network === 'testnet';
  if (!testnet && process.env.CONFIRM_MAINNET !== 'yes') throw new Error('This spends real TON and can not be undone. Set CONFIRM_MAINNET=yes to go on.');
  const plan = JSON.parse(readFileSync(`.launch/${network}.json`, 'utf8'));
  const client = new TonClient({
    endpoint: testnet ? 'https://testnet.toncenter.com/api/v2/jsonRPC' : 'https://toncenter.com/api/v2/jsonRPC',
    apiKey: process.env.TONCENTER_KEY,
  });
  const keys = await mnemonicToPrivateKey(need('DEPLOYER_MNEMONIC').trim().split(/\s+/));
  const deployer = client.open(WalletContractV5R1.create({ workchain: 0, publicKey: keys.publicKey, walletId: { networkGlobalId: testnet ? -3 : -239 } }));
  const minter = Address.parse(plan.minterRaw);
  const init = loadStateInit(Cell.fromBase64(plan.initBocBase64).beginParse());
  console.log('deployer:', deployer.address.toString({ testOnly: testnet, bounceable: false }));
  console.log('minter  :', plan.minter);
  if (await client.isContractDeployed(minter)) return console.log('already deployed');
  const have = await deployer.getBalance();
  if (have < toNano('0.6')) throw new Error(`the deployer holds ${Number(have) / 1e9} TON; fund it with about 1 TON first`);

  await deployer.sendTransfer({
    seqno: await deployer.getSeqno(),
    secretKey: keys.secretKey,
    sendMode: SendMode.PAY_GAS_SEPARATELY,
    messages: [internal({ to: minter, value: BigInt(plan.deployValueNano), init, bounce: false, body: Cell.fromBase64(plan.bodyBocBase64) })],
  });
  console.log('deployment sent. In a minute run: npm run verify-launch -w @egg/server');
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
