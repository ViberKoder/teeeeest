# Egg kinds, the tray and real sends

The game has four kinds of eggs. Their ids are the kind ids of the Egg SFT-Jetton (`multi-jetton/`): **1 egg, 2 golden, 3 diamond,
4 Cocoon**. The plain egg pays EGG; a golden, diamond or Cocoon egg pays **its own token** (that kind of the SFT), under the same
rules as the plain egg (a friend new to Egg, or the one reply egg of a pair; a pair pays once).

## Drops (the tray)
* Every player has a tray. An egg drops in every `tray_every` seconds (3 h), up to `tray_max` (5); a new player starts with
  `tray_start` (3). While the tray is full the timer waits.
* Each drop rolls its kind on the server (CSPRNG) by the **weights in Admin → Eggs** (`egg_kinds`, `lib/kinds.js`). A disabled kind
  never drops and can not be sent.
* With `egg_unlimited = 1` (default) the plain egg can always be sent; a drop that rolls "egg" is then just a plain drop. Rare eggs
  always come from the tray.
* An egg nobody hatched flies back to the tray after `egg_return_after` (24 h). Settings: Admin → Game → *Egg drops*.

## Sending, for real
* **From the app** (`/game/`): the player picks an egg in the tray and taps *Send an Egg*. The bot saves a prepared inline message
  (`savePreparedInlineMessage`) and the app opens Telegram's own chat chooser (`WebApp.shareMessage`). The message goes out from the
  player's account "via @hatchapp" with the Hatch button. A rare egg leaves the tray at once; a cancelled share gives it back.
* **From any chat**: type `@hatchapp` (or `@hatchapp golden`) and pick the egg. Turn on inline feedback in @BotFather
  (`/setinlinefeedback`, 100%) so the egg leaves the tray when it is picked (`handlers/chosen_inline_result.js`); without it the egg is
  taken at its first paying tap, and a second copy of the same golden egg finds the tray empty.
* The message is one big emoji, animated when the kind has a custom emoji id in Admin → Eggs (send the emoji to the bot to get its
  id). It turns into 🐣 when hatched.

## Ledger and supply
* EGG stays in `ledger` (unchanged, 1 B cap). The other kinds go to `kind_ledger`, each within its own cap (`cap_golden`,
  `cap_diamond`, `cap_cocoon` in Admin → Game; keep them equal to the kinds' `maxSupply` in the SFT minter). How much one hatch pays
  is the kind's *amount* in Admin → Eggs.
* Admin endpoint: `user.find` shows every kind's balance and the tray; `user.grant` gives tokens of any kind by hand (logged, within
  the caps); `user.tray` puts eggs into a player's tray.

## The app
* `app/public/game/` is the eggapp design (three.js eggs, tray, squads, Earn, dashboard) wired to the bot's endpoints through
  `Telegram.WebApp.Serverless` (`live.js`). Outside Telegram it runs on its demo data, as a design preview.
* The Mini App root redirects to `/game/`; the wallet (keys, claims, transfers) opens with `?wallet=1` (the game's balance label,
  the bot's Wallet button) or with a send link.

## Rare eggs on-chain (SFT claim)
Golden, diamond and Cocoon are kinds 2, 3 and 4 of the Egg SFT (`multi-jetton/`). The plain EGG stays on its own jetton, so the
same ledger is never claimable twice.

* **Server** (`app/tgcloud/lib/sft.js`, `lib/sftdict.js`, endpoint `sft`): a TVM dictionary `wallet address (267 bits) ->
  AirdropLeaf { startFrom, expiredAt, amounts: kind -> cumulative }` built from `kind_ledger` for verified wallets. Its root is signed
  by the bot's hot key (`PUBLISHER_SEED`) as a voucher `hash(epoch, root, minter)`; the voucher carries the cold key's certificate
  from the owner panel (`settings.multi_cert`). Roots are numbered (`sft_roots.epoch`) and rebuilt at most every 3 s when the ledger
  moved. The endpoint returns the ready `ClaimPayload` (voucher + Merkle proof with every other branch pruned) for the caller's own
  wallet only, and locks that wallet to the account.
* **Wallet** (`app/src/screens/Rare.tsx`, `chain/sft.ts`): balances per kind read from the player's SFT wallet, **Get tokens**
  (a transfer of one unit to yourself with the claim attached: everything signed lands in the wallet) and **Send on blockchain**
  (any kind, any TON address; the claim rides along when something is not credited yet). TonConnect fills the address of the
  player's external wallet. The game's Nest has both buttons (`?wallet=1&sft=1` / `&sft=send`).
* **Cost**: 0.1 TON is attached to a claim + transfer and 0.05 to a plain transfer; about 0.02 is spent, the rest comes back.
* **Tests** (`app/tests/sft.test.ts`): the plain-JS dictionary has the same hash as @ton/core's, and the payload served by the bot is
  accepted by the compiled contracts in the sandbox (claim to self, claim inside a transfer to a friend, a new epoch claiming only
  the new part, batch transfers, nothing served without a certificate).

What the owner does once (testnet first): deploy the SFT minter from the panel, register kinds 2-4 with the same caps as the
panel's `cap_*` settings, and sign the certificate for the bot's key with the cold key. Until then the app shows why claims wait.
