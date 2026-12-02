import { Address, beginCell, Cell, StateInit, storeStateInit, toNano } from '@ton/core';
import { codeHashes, eggMinterCode } from './artifacts';
import { MinterConfig, minterStateInit, onchainMetadata } from './contract';
import { topUpBody } from './messages';

const UNIT = 1_000_000_000n; // decimals 9: 1 EGG = 1e9 units

/**
 * The launch profile of the 1-billion-EGG game. Every number is a CEILING that can only be tightened on-chain afterwards
 * (`SetLimits` refuses to loosen), so they are chosen once, here, with the game's own rules in mind (docs/MAINNET.md).
 */
export const LAUNCH = {
  /** one billion EGG, ever (the bot's ledger counter stops at the same number) */
  maxSupply: 1_000_000_000n * UNIT,
  /**
   * The most that may be NEWLY promised per period, whatever the signing key does: 2 000 000 EGG an hour ≈ 48 M a day (4.8 % of
   * the supply). Planned pace is ~17 M a day; this leaves ~3x headroom for a viral day, and caps a stolen key.
   */
  maxGrowth: 2_000_000n * UNIT,
  periodSeconds: 3600,
  /**
   * No wallet can ever be owed more than burst + daily x days since launch. The game's biggest legitimate single earners are
   * channel-egg senders (bot cap 5 000 EGG/day) and friend-egg senders, so 100 000 EGG/day is far above any honest player,
   * and 1 000 000 EGG up front covers a viral first week without letting one wallet hold more than 0.1 % of the supply.
   */
  walletDaily: 100_000n * UNIT,
  walletBurst: 1_000_000n * UNIT,
  /** TON sent with the deployment (it stays in the minter to pay storage; the minter never needs more than a few cents a year) */
  deployValue: toNano('0.25'),
};

export interface LaunchInput {
  network: 'mainnet' | 'testnet';
  /** cold wallet that governs the token (rotate the key, tighten limits). Can NOT mint. */
  admin: Address;
  /** 32-byte ed25519 public key whose signature makes a root valid (the bot holds the secret) */
  publisherKey: Buffer;
  launchAt?: number;
  name?: string;
  symbol?: string;
  description?: string;
  /** https:// or ipfs:// */
  image?: string;
  overrides?: Partial<Pick<MinterConfig, 'maxSupply' | 'maxGrowth' | 'periodSeconds' | 'walletDaily' | 'walletBurst'>>;
}

export interface LaunchPlan {
  config: MinterConfig;
  address: Address;
  /** the minter's address in the form wallets expect for the network (non-bounceable: it does not exist yet) */
  addressText: string;
  init: Cell;
  body: Cell;
  deployValue: bigint;
  codeHash: string;
  warnings: string[];
  /** ton://transfer link a wallet app (Tonkeeper) opens: the owner signs the deployment with their OWN wallet, no key leaves it */
  deeplink: string;
}

const b64url = (c: Cell) => c.toBoc().toString('base64url');

/** Validates the numbers and builds everything a deployment needs. Throws on anything unsafe; returns warnings for the borderline. */
export function launchPlan(input: LaunchInput): LaunchPlan {
  const o = input.overrides ?? {};
  const maxSupply = o.maxSupply ?? LAUNCH.maxSupply;
  const maxGrowth = o.maxGrowth ?? LAUNCH.maxGrowth;
  const periodSeconds = o.periodSeconds ?? LAUNCH.periodSeconds;
  const walletDaily = o.walletDaily ?? LAUNCH.walletDaily;
  const walletBurst = o.walletBurst ?? LAUNCH.walletBurst;
  const warnings: string[] = [];

  if (input.publisherKey.length !== 32) throw new Error('publisher key must be 32 bytes');
  if (input.publisherKey.every((b) => b === 0)) throw new Error('publisher key is all zeros');
  if (input.admin.workChain !== 0) throw new Error('admin must be a basechain (workchain 0) address');
  if (maxSupply <= 0n) throw new Error('maxSupply must be positive');
  if (maxGrowth <= 0n || maxGrowth > maxSupply) throw new Error('maxGrowth must be in (0, maxSupply]');
  if (!Number.isInteger(periodSeconds) || periodSeconds < 60) throw new Error('periodSeconds must be an integer >= 60');
  if (walletDaily <= 0n || walletBurst <= 0n || walletBurst > maxSupply) throw new Error('wallet limits must be positive and within the supply');
  const perDay = maxGrowth * BigInt(Math.max(1, Math.floor(86_400 / periodSeconds)));
  if (perDay * 20n > maxSupply) warnings.push('maxGrowth allows more than 5 % of the supply per day');
  if (maxSupply === LAUNCH.maxSupply && maxGrowth * 24n < 17_000_000n * UNIT) warnings.push('maxGrowth is below the planned 17 M EGG/day: the bot will stall when it is used up');
  if (input.network === 'mainnet' && !input.image) warnings.push('no IMAGE: wallets will show the token without a picture');

  const config: MinterConfig = {
    maxSupply, admin: input.admin, publisherKey: input.publisherKey, maxGrowth, periodSeconds, walletDaily, walletBurst,
    launchAt: input.launchAt ?? Math.floor(Date.now() / 1000),
    metadata: onchainMetadata({
      name: input.name ?? 'Egg', symbol: input.symbol ?? 'EGG', decimals: 9,
      description: input.description ?? 'Hatch eggs. Earn EGG. 1 000 000 000 exist, no more.', image: input.image,
    }),
  };
  const { init, address } = minterStateInit(config, eggMinterCode);
  const body = topUpBody();
  const testOnly = input.network === 'testnet';
  const addressText = address.toString({ testOnly, bounceable: false });
  const initBoc = beginInit(init);
  const deeplink = `ton://transfer/${addressText}?amount=${LAUNCH.deployValue}&bin=${b64url(body)}&init=${b64url(initBoc)}`;
  return {
    config, address, addressText, init: initBoc, body, deployValue: LAUNCH.deployValue, codeHash: codeHashes.minter, warnings, deeplink,
  };
}

/** a StateInit as a cell (code + data), the form wallet apps take in the `init` parameter */
function beginInit(init: StateInit): Cell {
  return beginCell().store(storeStateInit(init)).endCell();
}
