// Where the token lives and how the game pays. Not secret (keys live in lib/publisherkey.js, git-ignored).
export const NETWORK = 'testnet';
export const TONCENTER = 'https://testnet.toncenter.com/api/v2';
export const MINTER = '0:924d81f700c7d43a126263a9f79f6cb6354a64ecd9f84002be602846820d4b5b';

// The bot's own wallet: funds prepared wallets' first request and writes the public stats beacon.
export const VAULT = '0:7c77010e031806c6dc74fcad8541b51c24658d42caae7150dc51cbc8b65f7e6a';

export const BOT_USERNAME = 'hatchapp';
export const APP_URL = 'https://app8930916503.tgcloud.ai/';

/** Telegram ids allowed to publish posts and see admin stats. */
export const ADMINS = [1255314241];

// ---- the game (amounts in EGG, 1 EGG = 1e9 units) ----
export const EGG = 1000000000n;
/** The whole supply of the game: 1 billion eggs, ever. The ledger never promises more than this (see ledger.js, `supply` table). */
export const MAX_SUPPLY = 1_000_000_000n * EGG;

/** The channel where the Egg post lives: forwards of its posts are what the repost bonus counts (empty = any post the bot published). */
export const POST_FORWARD_MIN_MEMBERS = 5; // a group must have at least this many members for a forward to pay

// ---- the first claim's network fee, paid by the bot (once per account, only for players who earned something)
export const GAS_AMOUNT = 100000000n; // 0.1 TON: a claim attaches 0.08 and gets most of it back
export const GAS_MIN_EARNED = 3n * EGG;
export const GAS_DAILY_BUDGET = 50; // accounts per day

// ---- public stats beacon (written on-chain by the vault, read by hatch.tg) ----
export const BEACON_EVERY = 60; // seconds, at most; only when something changed (costs ~0.0001 TON: the bot pays itself)
