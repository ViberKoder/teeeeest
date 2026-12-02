# The Hatch bot on Telegram Serverless

Everything runs on Telegram's own infrastructure (`app/tgcloud/`): no server of ours.

| Piece | What it does |
|---|---|
| `handlers/message.js` | `/start` (also `ref_<id>` invites and `send-<user>-<amount>` links), `/balance`, `/send @user 10` (opens the wallet prefilled — the player confirms with their own key), admins: `/post [@channel] [text]`, `/stats` |
| `handlers/channel_post.js` | an admin's own channel post containing `#hatch` gets the Hatch button |
| `handlers/inline_query.js` | `@hatchapp` in any chat sends an egg (one person hatches it) |
| `handlers/callback_query.js` | Hatch under a post: +1 EGG once per player per post; hatching a friend's egg: +1 for the hatcher, +2 for the sender; never your own egg |
| `handlers/my_chat_member.js` | remembers channels where **one of our admins** made the bot an administrator — only there it publishes or adopts posts |
| `schema.js` | `users`, `ledger` (one row per credit, unique `ref`, amounts in units — a balance is `SUM`), `posts`, `eggs`, `chats`, `roots` (log of signed roots), `prepared` |
| `endpoints/me, link, entitlement, walletFor, prepared, adopt, gas, stats, lookup` | what the wallet and the explorer call (the platform verifies Telegram `initData`) |

**Game rules** (defaults in `lib/settings.js`, editable in the admin panel — see `docs/ADMIN.md`; the text below is the default): post hatch +1, friend's egg +1 (sender +2), referrer +25 %; per player at most 300 EGG a day (checked in the same SQL statement as the insert); the same sender/hatcher pair at most 3 times a day; 10 of a player's eggs hatched per day (`SENDS_PER_DAY`); callback data of an egg carries a MAC so a modified client can not change it.

**Enable inline mode** for the bot in @BotFather (`/setinline`) — only the bot's owner can.

**Roots are signed on demand, not published** (`lib/snapshot.js`). When the wallet asks for an entitlement (opening the wallet, Hatch, Send), the bot builds the sum-Merkle tree from the ledger (at most every 3 s), signs the root with the publisher key (`tgcloud/lib/publisherkey.js`, git-ignored) and returns the player's amount, proof and the signed root. Nothing is sent to the blockchain; the player carries the root into their own claim and pays that claim's network fee. Only players whose wallet link verified (ed25519, checked in the runtime) enter a tree. The bot refuses to sign a root the contract would reject (growth budget, read from the minter). Every root ever signed stays in the append-only `roots` table (seq, root, total, signature); only the newest keeps its leaf set. The pure-JS crypto / tree / BoC code is tested against the SDK and the real contracts in `server/tests/cloudlib.test.ts`.

**In the wallet.** The balance shows everything that is yours (on-chain + signed + just earned). **Send** claims and sends in ONE signed request (`AskToClaim` carries a `TransferIntent`; the minter echoes it in `ClaimCredit` and the wallet sends right after crediting).

Limits worth knowing: the daily cap is per player, not per device (no anti-sybil); the contract allows at most `maxGrowth` EGG per hour to be published.

## Sending to a @username (also to people who never opened the wallet)

A wallet is prepared for every @username that someone sends to, **with no secret stored**: its key is `HMAC-SHA256(master secret, username)`, so the address can be computed on demand.

1. The sender types `@username`; the app asks the bot (`walletFor`) for the address: the person's own wallet if they already have one, otherwise the prepared one.
2. The sender makes an ordinary transfer to that address (TON, EGG, anything). The app offers "Tell @username" (a `t.me/<bot>?start=claim` link).
3. On their first visit the bot sees, through the platform-verified `initData`, that this account owns the username and that money may be waiting (`prepared`). The app creates a key **on the user's device** and sends the bot a rotation proof signed by it. The bot — which can derive the old key — deploys the wallet and moves it to the new key (`adopt`; WalletTg key rotation, the address does not change; a few cents of TON from the bot's vault pay for the first request if the wallet has none). From then on the bot's key is worthless: the wallet is the user's alone, and everything sent to it is already there.
4. The account is linked with a signature by the new key (the server accepts it because the chain shows that key for the address).

Pure-JS tests (`server/tests/cloudlib.test.ts`) run exactly this against the real wallet contract: the bot deploys and rotates, then the bot's key is rejected and the user's key works.

Not covered: if nobody ever opens the wallet, the money stays at that address (a refund path is not built); and until the first visit the bot can derive that wallet's key (the same custody trust as any account recovery) — if the master secret leaks, wallets that were not taken over yet are at risk. A username that changes hands before the first visit goes to its new owner.

## The bot's own wallet

`VAULT` pays three small things: the first network fee of a player who earned at least 3 EGG and has no TON (`gas`, once per account, 50 accounts/day), the first request of a prepared wallet, and the **stats beacon** (an on-chain comment `egg-stats:v1 {…}` to itself, at most every 5 minutes, only when numbers changed). Keep it funded.

## Reactions and views of channel posts
`handlers/message_reaction_count.js` stores the total of Telegram reactions on each post (the bot must be a channel administrator). Views are read from the public embed page by `app/scripts/sync-views.mjs` (the bot's runtime can not reach t.me) and written back through the operator endpoint `opPosts`; see `docs/EXPLORER.md`.


## Game rules (final, 1 billion eggs)

* **Supply:** 1 000 000 000 EGG in total, ever (`MAX_SUPPLY`, `supply` table). Every credit moves one guarded counter; when it would pass the cap the credit is refused ('supply'). Set the contract's `MAX_SUPPLY=1000000000000000000` (9 decimals) and a `MAX_GROWTH` of about twice the planned pace (17 M EGG/day is about 1.5 M an hour) before launch.
* **Under the Egg post:** one egg per player per UTC day, under whichever post (`post:<user>:<day>`, `reward_post`). The bot then forwards the original post to the player's private chat so a forward of it is a forward of the post itself. The post has two buttons: *Hatch* (callback) and *Open Egg* (a link that survives forwarding).
* **Eggs to a friend (inline):** pays only a friend who is NEW to Egg (the tap that creates their account), or the one reply egg of a pair that already paid the other way. A `(sender, recipient)` pair pays once ever (`pairs`, unique). Each side gets `reward_friend` (1), `reward_premium` (3) for a Premium side; a Premium newcomer also pays their sender 3. An egg that pays nothing for a tapper is not used up.
* **Eggs in a channel:** sent through inline mode in a channel; activations = subscribers (`getChatMemberCount`, bot must be admin to see it, else `channel_fallback`), only new players pay, the egg bursts after 24 h (checked on every tap and swept by activity). The sender earns per activation, up to `channel_sender_daily` a day.
* **Forwards:** a forward of the Egg post into a group where the bot is (at least 5 members) pays `reward_forward` once per player per group per day.
* **Tasks** (`/v1/tasks`, `lib/tasks.js`): once per player, checked on the server, never on the client's word. On-chain (tonapi): first claim, first transfer to another wallet. From our own data: first paid friend egg, three friends, joined a squad, Telegram Premium, hatched on 7 different days, first channel egg that brought a player. The data-based ones pay only players who have already earned by playing. Rewards are `reward_task_<id>` in the admin panel.
* **Squads** (`/v1/squad`, `lib/squads.js`): a player creates a squad (after a first hatch) or joins one by search, by `t.me/<bot>?startapp=squad_<id>` or by the bot link `?start=squad_<id>`; one change a day. A squad's weekly score is what its members earned **by playing** (`post`, `inline`, `sender`, `chsender`, `forward`) while they were in it (every ledger row stores the squad at that moment); tasks and prizes do not count. The best three squads of a finished week pay every member who scored for them (`squad_prize_1..3`, default 50 / 25 / 10 EGG), settled lazily in chunks of 150 through `credit()` — so the 1 B cap holds and a retry never pays twice. The app shows the squad's own member rating and the weekly boards.
* **Leaderboard** (`/v1/leaderboard`): players by what they earned by playing, this week or ever; shows the public Telegram @username or an anonymous number.
* **Spread map:** the interface language Telegram reports (`users.lang`), shown on the explorer; a language map, not a location map.
* **Removed:** referral percentages, the inviter chain, daily caps, pair caps, channel battles, the widget. Their tables stay in the schema so no migration drops data.