import { table, integer, text, index, uniqueIndex } from 'sdk/db';

// Reward ledger of the Hatch game. There is NO balance column: a player's total is always
// (number of rows in `hatches`) x REWARD, so it can never drift from the log.
export const users = table('users', {
  tgId: integer('tg_id').primaryKey(),
  // wallet link: the address, the WalletTg public key and the signature that proves control of it.
  // The signature is verified by the operator (Node, ed25519) before an address enters a Merkle tree.
  address: text('address').unique(),
  // the @username Telegram reports for this account (lowercase, without @); lets transfers sent to @username find their owner
  username: text('username'),
  // display name and avatar Telegram reports when the player opens the app (Mini App init data); shown in lists instead of "Player 1234"
  name: text('name'),
  photo: text('photo'),
  publicKey: text('public_key'),
  linkSig: text('link_sig'),
  // who invited this player (set once, from /start ref_<id>)
  referrer: integer('referrer'),
  // when the bot paid this player's first network fee (once per account)
  gasAt: integer('gas_at').notNull().default(0),
  // set by an admin: the account stops earning (what it was already promised in signed roots stays claimable)
  banned: integer('banned').notNull().default(0),
  // 1 once the signature was checked (ed25519) and the address was derived from that key
  verified: integer('verified').notNull().default(0),
  // 1 once this address was included in a root sent on-chain: from then on it is the account's wallet for good
  // (a second wallet could otherwise claim the same ledger again from an older root)
  locked: integer('locked').notNull().default(0),
  createdAt: integer('created_at').notNull(),
  // interface language Telegram reports (for the spread map) and the channel this player last hatched in (their team in the battles)
  lang: text('lang'),
  team: integer('team').notNull().default(0),
  // the squad the player belongs to (0 = none) and when they last joined or left one (a day's cooldown between changes)
  squad: integer('squad').notNull().default(0),
  squadAt: integer('squad_at').notNull().default(0),
  // 1 while Telegram reports Premium for this account (refreshed on every contact; sets the 3-egg rewards)
  premium: integer('premium').notNull().default(0),
  // the egg tray: when the drop timer was last settled (0 = never opened; the first contact fills the starting eggs)
  trayAt: integer('tray_at').notNull().default(0),
});

export const hatches = table('hatches', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  chatId: integer('chat_id').notNull(),
  messageId: integer('message_id').notNull(),
  tgId: integer('tg_id').notNull(),
  ts: integer('ts').notNull(),
}, (t) => ({
  oncePerPost: uniqueIndex('uq_hatch_once').on(t.chatId, t.messageId, t.tgId),
  byUser: index('idx_hatch_user').on(t.tgId, t.ts),
}));

// Merkle proofs of roots (legacy table, not used any more), filled by the operator after each PublishRoot (the contract is the authority).
export const proofs = table('proofs', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  epoch: integer('epoch').notNull(),
  address: text('address').notNull(),
  cumulative: text('cumulative').notNull(),
  proof: text('proof').notNull(),
  commitment: text('commitment').notNull(),
}, (t) => ({
  once: uniqueIndex('uq_proof').on(t.epoch, t.address),
  byAddr: index('idx_proof_addr').on(t.address, t.epoch),
}));

// The publisher's state machine (a single row): what is in flight on-chain and when the last root went out.
export const state = table('state', {
  id: integer('id').primaryKey(),
  lockUntil: integer('lock_until').notNull().default(0),
  lastPublishAt: integer('last_publish_at').notNull().default(0),
  lastCommitment: text('last_commitment').notNull().default(''),
  pendingEpoch: integer('pending_epoch').notNull().default(0),
  pendingCommitment: text('pending_commitment').notNull().default(''),
  pendingLeaves: text('pending_leaves').notNull().default(''),
  sentAt: integer('sent_at').notNull().default(0),
});

// Transfers sent to a @username through the vault. One row per deposit (eventKey = the deposit's own id), so a deposit is
// paid out at most once; the row also walks queued -> sent -> done as the vault's requests are confirmed.
export const payouts = table('payouts', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  eventKey: text('event_key').notNull(),
  kind: text('kind').notNull(), // 'ton' | 'egg'
  amount: text('amount').notNull(), // what is paid out (jetton units or nanoTON)
  toAddress: text('to_address').notNull(),
  reason: text('reason').notNull(), // 'claim' | 'refund'
  status: text('status').notNull().default('queued'),
  sentSeqno: integer('sent_seqno').notNull().default(0),
  sentAt: integer('sent_at').notNull().default(0),
  createdAt: integer('created_at').notNull(),
}, (t) => ({
  once: uniqueIndex('uq_payout_event').on(t.eventKey),
  byStatus: index('idx_payout_status').on(t.status, t.id),
}));

// Wallets prepared for @usernames that have not opened the wallet yet (the key is derived, nothing secret is stored here).
export const prepared = table('prepared', {
  username: text('username').primaryKey(),
  address: text('address').notNull(),
  issuedAt: integer('issued_at').notNull(),
  // who asked for it first (rate limit: this table must not grow with every username anyone can type)
  issuedBy: integer('issued_by').notNull().default(0),
  adoptedBy: integer('adopted_by').notNull().default(0),
  fundedAt: integer('funded_at').notNull().default(0),
  sentAt: integer('sent_at').notNull().default(0),
});

// Every root the publisher key ever signed (an append-only public log: seq, root, total, signature). Only the newest keeps its
// leaf set (needed to build proofs); an auditor can ask for any root's leaves from the log's mirror.
export const roots = table('roots', {
  seq: integer('seq').primaryKey(),
  version: text('version').notNull(),
  treeRoot: text('tree_root').notNull(),
  total: text('total').notNull(),
  signature: text('signature').notNull(),
  leaves: text('leaves').notNull().default(''),
  createdAt: integer('created_at').notNull(),
});

// The ledger: every EGG a player was ever promised, one row per event. `ref` makes each event count once
// (e.g. "post:<chat>:<msg>:<user>", "egg:<key>:<user>"). There is no balance column: a balance is SUM(amount).
export const ledger = table('ledger', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  tgId: integer('tg_id').notNull(),
  amount: integer('amount').notNull(), // jetton units (1 EGG = 1e9)
  kind: text('kind').notNull(), // post | inline | sender | ref | legacy
  ref: text('ref').notNull(),
  ts: integer('ts').notNull(),
  // the player's squad at the moment of the event (a squad's weekly score is what its members earned while they were in it)
  squad: integer('squad').notNull().default(0),
}, (t) => ({
  bySquad: index('idx_ledger_squad').on(t.squad, t.ts),
  once: uniqueIndex('uq_ledger_ref').on(t.ref),
  byUser: index('idx_ledger_user').on(t.tgId, t.ts),
  byTime: index('idx_ledger_ts').on(t.ts),
}));

// Channel posts with a Hatch button (published by an admin).
export const posts = table('posts', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  chatId: integer('chat_id').notNull(),
  messageId: integer('message_id').notNull(),
  username: text('username'), // public channel username, for views
  createdBy: integer('created_by').notNull(),
  createdAt: integer('created_at').notNull(),
  hatches: integer('hatches').notNull().default(0),
  views: integer('views').notNull().default(0),
  viewsAt: integer('views_at').notNull().default(0),
  editedAt: integer('edited_at').notNull().default(0),
  // reactions (Telegram's own likes) counted by the channel; the Bot API reports them only as a total
  reactions: integer('reactions').notNull().default(0),
  caption: text('caption'),
  // 0 = closed by an admin: the button stops paying
  active: integer('active').notNull().default(1),
}, (t) => ({
  once: uniqueIndex('uq_post').on(t.chatId, t.messageId),
}));

// Eggs sent into chats through inline mode (created at the first hatch).
export const eggs = table('eggs', {
  key: text('key').primaryKey(), // sender:nonce
  sender: integer('sender').notNull(),
  max: integer('max').notNull(),
  hatched: integer('hatched').notNull().default(0),
  createdAt: integer('created_at').notNull(),
  editedAt: integer('edited_at').notNull().default(0),
  // the kind (1 egg, 2 golden, 3 diamond, 4 cocoon: the SFT kind ids), whether it was taken out of the sender's tray, and whether it
  // flew back there unhatched (after `egg_return_after` seconds, or when the sender cancelled the share)
  kind: integer('kind').notNull().default(1),
  reserved: integer('reserved').notNull().default(0),
  returned: integer('returned').notNull().default(0),
}, (t) => ({
  bySender: index('idx_eggs_sender').on(t.sender, t.createdAt),
}));

// Channels and groups where the bot is an administrator (it can publish there).
export const chats = table('chats', {
  chatId: integer('chat_id').primaryKey(),
  title: text('title'),
  username: text('username'),
  kind: text('kind'),
  isAdmin: integer('is_admin').notNull().default(0),
  updatedAt: integer('updated_at').notNull(),
});

// Admin-editable settings (the game's numbers and the active token). Missing keys fall back to the defaults in lib/settings.js.
export const settings = table('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: integer('updated_at').notNull().default(0),
});

// Admins added from the panel (the ones in lib/config.js are the root admins and can not be removed here).
export const admins = table('admins', {
  tgId: integer('tg_id').primaryKey(),
  addedBy: integer('added_by').notNull(),
  at: integer('at').notNull(),
});

// Everything an admin did, newest first in the panel.
export const adminLog = table('admin_log', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  tgId: integer('tg_id').notNull(),
  action: text('action').notNull(),
  detail: text('detail').notNull().default(''),
  ts: integer('ts').notNull(),
}, (t) => ({ byTime: index('idx_admin_log_ts').on(t.ts) }));

// LEGACY (see below). One row per daily Hatch under a channel post: the score of the weekly channel battles (week = Monday-based index).
export const chatHits = table('chat_hits', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  week: integer('week').notNull(),
  chatId: integer('chat_id').notNull(),
  tgId: integer('tg_id').notNull(),
  ts: integer('ts').notNull(),
}, (t) => ({
  byWeek: index('idx_hits_week').on(t.week, t.chatId),
  once: uniqueIndex('uq_hits').on(t.week, t.chatId, t.tgId, t.ts),
}));

// Squads: teams the players create inside the app (Notcoin-style). Weekly score = EGG the members earned while in the squad.
export const squads = table('squads', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  nameKey: text('name_key').notNull().unique(),
  ownerId: integer('owner_id').notNull(),
  // an optional t.me link to the squad's own chat or channel
  link: text('link').notNull().default(''),
  createdAt: integer('created_at').notNull(),
});

// ---- the final rules (1 billion eggs) ----
// Who sent an egg to whom and got paid for it: (sender, recipient) is unique, so a person can earn from the same friend only once.
export const pairs = table('pairs', {
  sender: integer('sender').notNull(),
  recipient: integer('recipient').notNull(),
  ts: integer('ts').notNull(),
}, (t) => ({
  once: uniqueIndex('uq_pair').on(t.sender, t.recipient),
  byRecipient: index('idx_pair_recipient').on(t.recipient),
}));

// Eggs sent into a channel: as many activations as the channel has subscribers, only new players pay, and the egg bursts after 24 hours.
export const drops = table('drops', {
  key: text('key').primaryKey(), // sender:nonce
  sender: integer('sender').notNull(),
  chatId: integer('chat_id').notNull().default(0), // 0 until the bot sees the post (it is not an admin there)
  messageId: integer('message_id').notNull().default(0),
  inlineMessageId: text('inline_message_id'),
  total: integer('total').notNull(),
  left: integer('left').notNull(),
  createdAt: integer('created_at').notNull(),
  expiresAt: integer('expires_at').notNull(),
  editedAt: integer('edited_at').notNull().default(0),
  burst: integer('burst').notNull().default(0),
}, (t) => ({
  byExpiry: index('idx_drops_expiry').on(t.burst, t.expiresAt),
}));

// The hard limit: one row, `issued` only ever grows and never passes `cap` (a single guarded UPDATE, so two taps can not overrun it).
export const supply = table('supply', {
  id: integer('id').primaryKey(),
  issued: integer('issued').notNull().default(0),
});

// ---- the owner's control panel ----
// Kinds of eggs (egg, golden, diamond, cocoon): how often each one drops and what it looks like. `id` is the kind id in the
// SFT-Jetton contract (multi-jetton/). Missing rows fall back to the defaults in lib/kinds.js.
export const eggKinds = table('egg_kinds', {
  id: integer('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  emoji: text('emoji').notNull().default(''),
  // id of a Telegram custom (animated) emoji; the bot sends it in messages and inline results
  customEmojiId: text('custom_emoji_id').notNull().default(''),
  // relative chance of dropping (any scale: the chance is weight / sum of the enabled weights)
  weight: integer('weight').notNull().default(0),
  // how many units of this kind one drop gives, as a decimal string ("1", "0.5")
  amount: text('amount').notNull().default('1'),
  enabled: integer('enabled').notNull().default(1),
  sort: integer('sort').notNull().default(0),
  updatedAt: integer('updated_at').notNull().default(0),
});

// Tasks the owner adds from the panel (the built-in ones live in lib/tasks.js). Paid once per player: ledger ref `task:ct<id>:<tg>`.
export const customTasks = table('custom_tasks', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  type: text('type').notNull(), // link | channel | code
  title: text('title').notNull(),
  hint: text('hint').notNull().default(''),
  url: text('url').notNull().default(''),
  // channel tasks: @username or numeric id of the channel the player must join (the bot must be an administrator there)
  chat: text('chat').notNull().default(''),
  // code tasks: the secret word (compared without case and spaces)
  code: text('code').notNull().default(''),
  reward: text('reward').notNull().default('0'), // EGG units
  active: integer('active').notNull().default(1),
  sort: integer('sort').notNull().default(0),
  createdAt: integer('created_at').notNull(),
});

// ---- egg kinds (SFT): golden, diamond and Cocoon eggs are their own tokens in the Egg SFT-Jetton ----
// The tray: how many eggs of each kind a player holds to send. Eggs drop in on a timer, the kind rolled by the admin-set odds.
export const tray = table('tray', {
  tgId: integer('tg_id').notNull(),
  kind: integer('kind').notNull(),
  n: integer('n').notNull().default(0),
}, (t) => ({
  once: uniqueIndex('uq_tray').on(t.tgId, t.kind),
}));

// Earnings in the OTHER kinds (2 golden, 3 diamond, 4 cocoon), in each kind's own units. EGG (kind 1) stays in `ledger`.
// Same rules as `ledger`: one row per event, `ref` unique, no balance column.
export const kindLedger = table('kind_ledger', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  tgId: integer('tg_id').notNull(),
  kind: integer('kind').notNull(),
  amount: integer('amount').notNull(),
  event: text('event').notNull(), // inline | sender | task | admin
  ref: text('ref').notNull(),
  ts: integer('ts').notNull(),
}, (t) => ({
  once: uniqueIndex('uq_kind_ledger_ref').on(t.ref),
  byUser: index('idx_kind_ledger_user').on(t.tgId, t.kind),
}));

// Per-kind supply counters: `issued` never passes the kind's cap (the same number as the kind's maxSupply in the minter).
export const kindSupply = table('kind_supply', {
  kind: integer('kind').primaryKey(),
  issued: integer('issued').notNull().default(0),
});

// Messages the owner sends to every player. Sent in small steps (Telegram allows ~30 messages a second); `cursor` is the
// last Telegram id reached, so a step that is retried never sends twice, and `lockUntil` keeps two panels from sending at once.
export const broadcasts = table('broadcasts', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  text: text('text').notNull(),
  buttonText: text('button_text').notNull().default(''),
  buttonUrl: text('button_url').notNull().default(''),
  audience: text('audience').notNull().default('all'), // all | wallet | squad | premium
  status: text('status').notNull().default('ready'), // ready | running | paused | done
  cursor: integer('cursor').notNull().default(0),
  sent: integer('sent').notNull().default(0),
  failed: integer('failed').notNull().default(0),
  total: integer('total').notNull().default(0),
  lockUntil: integer('lock_until').notNull().default(0),
  createdBy: integer('created_by').notNull(),
  createdAt: integer('created_at').notNull(),
  finishedAt: integer('finished_at').notNull().default(0),
});

// Signed roots of the SFT (multi-jetton) claim tree: rare kinds per verified wallet. `epoch` is what the voucher signs, and a wallet
// only ever accepts a newer epoch, so roots are numbered and never rewritten. Only the newest keeps its leaf set.
export const sftRoots = table('sft_roots', {
  epoch: integer('epoch').primaryKey(),
  version: text('version').notNull(),
  minter: text('minter').notNull(),
  root: text('root').notNull(),
  signature: text('signature').notNull(),
  leaves: text('leaves').notNull().default(''),
  createdAt: integer('created_at').notNull(),
});
