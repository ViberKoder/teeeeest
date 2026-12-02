# Mainnet launch

Everything up to the deployment is prepared and tested; the deployment itself spends real TON and can not be undone, so it is a
separate, deliberate step done **with your own wallet**. No seed phrase, bot token or key ever goes into a chat or into this repository.

## What is fixed at deployment (and why)

The minter's limits can only be **tightened** afterwards, never loosened (`LimitsLoosened`), so they are chosen once, in
[`sdk/src/launch.ts`](../sdk/src/launch.ts) (`LAUNCH`), and pinned by `sdk/tests/launch.test.ts`.

| Parameter | Value | Reason |
|---|---|---|
| Max supply | 1 000 000 000 EGG (decimals 9 → `1e18` units) | the game's hard cap; the bot's ledger counter stops at the same number |
| Growth cap | 2 000 000 EGG per hour (≈ 48 M a day) | planned pace is ~17 M a day, so ~3× headroom for a viral day; it is also the most a stolen signing key can ever promise per hour before the admin rotates it |
| Per-wallet cap | 1 000 000 EGG up front + 100 000 EGG a day | no honest player gets near it (channel-egg senders are capped at 5 000 a day by the bot); one wallet can never hold more than 0.1 % of the supply early on |
| Admin | your **cold** wallet | rotates the signing key, tightens limits, edits metadata. **Can not mint.** |
| Publisher key | generated on your machine (`gen-secrets`) | its secret stays in the bot only |

If the hour's 2 M EGG is used up, the bot keeps counting but does not sign a root the contract would refuse; players just see the new
EGG a little later (nothing is lost). Lower is safer, higher is impossible later — raise it **before** deploying if you expect more.

## Decision: one minter, no claim shards (yet)

`docs/SCALING.md` describes claim shards. They are **not** built, and the launch uses a single minter:

* A claim happens only when a player sends EGG out of the app (not on every earn). 100 M claims over a month is ≈ 40 per second on
  average; a single contract can do that, and the growth cap above also limits how fast value can flow through it.
* Sharding changes the address rule of every player's jetton wallet, so it can only be added **in a new token contract**, never to
  this one. If measurements on mainnet show the minter becoming the bottleneck (claims bouncing or queueing), the answer is a new
  sharded minter with a one-time migration (old EGG burned, new minted 1:1 through a signed migration root) — a deliberate, announced
  event, not a hot patch.
* Trigger to revisit: sustained > 50 claims per second at the minter, or p95 claim confirmation > 30 s.

This is a trade-off, not a free choice: it keeps the self-reviewed, tested contract exactly as it is, at the price of a possible migration if the game truly reaches
hundreds of millions of daily claimants.

## Step by step (about 20 minutes)

Use a computer you trust. `npm install` first.

1. **Admin wallet.** The address of a wallet you control and rarely use (Tonkeeper, a hardware wallet, later a multisig). Not the deployer, not the bot.
2. **API keys** (free tiers work for a test, not for a launch): a toncenter key (`@tonapibot`) and a tonapi.io key.
3. **Secrets, on your machine:**
   ```bash
   NETWORK=mainnet TONCENTER_KEY=<toncenter key> TONAPI_KEY=<tonapi key> npm run gen-secrets -w @egg/server
   ```
   Writes `app/tgcloud/lib/publisherkey.js` and `opkey.js` (git-ignored, mode 0600) and prints only **public** values: the publisher public key and the bot's vault address. **Back both files up offline.** If `PUBLISHER_SEED` is lost no new roots can be signed (the admin can rotate to a new key; what was already promised stays claimable); if `PREP_MASTER` is lost, wallets prepared for @usernames that were not taken over yet are lost.
4. **Plan** (public values only):
   ```bash
   NETWORK=mainnet ADMIN_ADDRESS=<admin> PUBLISHER_KEY=<public key from step 3> IMAGE=https://…/egg.png npm run launch-plan -w @egg/server
   ```
   Prints the **future minter address** and every parameter; saves `server/.launch/mainnet.json`. Check the numbers. The address is fixed by the plan (it depends on every parameter and on the launch time).
5. **Deploy**, one of two ways (costs ≈ 0.25 TON, of which most stays in the minter for storage):
   * **A. From your wallet app, no secret anywhere:** open the `deeplink` from `.launch/mainnet.json` in the wallet app that pays (Tonkeeper handles `ton://transfer?...&init=…&bin=…`). Check that the address and amount match step 4 and confirm.
   * **B. From a throwaway deployer:** `npm run gen-wallet -w @egg/server`, send it ~1 TON, then
     `NETWORK=mainnet CONFIRM_MAINNET=yes DEPLOYER_MNEMONIC="…" TONCENTER_KEY=… npm run deploy-minter -w @egg/server` (the mnemonic only in your own shell, never in a chat).
6. **Verify on-chain:** `NETWORK=mainnet npm run verify-launch -w @egg/server` compares code hash, supply, limits, key and admin with the plan. Do not go on if anything says FAIL.
7. **Point the bot at it:** `NETWORK=mainnet VAULT=<vault address from step 3> npm run set-network -w @egg/server` rewrites `app/tgcloud/lib/config.js` and prints the app's build variables. Send **~1 TON** to the vault (it pays first network fees: up to `gas_daily_budget` × `gas_amount` = 50 × 0.1 = 5 TON a day at the defaults, and the stats beacon; lower the budget in the admin panel if you want a ceiling).
8. **Ledger.** The Serverless database still holds **testnet** promises. They would become claimable mainnet EGG. For a clean mainnet start give the bot an empty database (a fresh Serverless app, or clear `ledger`, `supply`, `roots`, `pairs`, `drops`, `eggs`, `squads` and the users' wallet links) *before* the first mainnet root is signed. Decide this first; it can not be undone once a root is signed.
9. **Ship the bot and the app:** `npx tgcloud push && npx tgcloud migrate --yes`, then `VITE_NETWORK=mainnet VITE_JETTON_MASTER=<minter> VITE_TONCENTER_KEY=<key> npm run deploy -w @egg/app` (`docs/DEPLOY.md` §3). `TGCLOUD_TOKEN` comes from @BotFather's Serverless section; the token that was pasted into the chat earlier is burnt — revoke it and use a new one.
10. **Smoke test with two accounts:** hatch, send an egg, make a first claim, send EGG to the second wallet, open the minter in tonviewer. Then the tasks (first claim, first transfer) pay.

## Rollback

Before any root is signed, nothing is promised: delete `.launch/mainnet.json` and deploy a new minter (a different address). After promises exist, the minter is the token: governance (`ChangePublisherKey`, tighten limits, `DropAdmin`) is all there is — by design.

## Not covered

* Not externally audited (`docs/SECURITY_REVIEW.md`). Before real money, an outside audit of `contracts/` is strongly advised.
* Squad prizes and tasks are paid from the same 1 B counter as everything else: they can never exceed the cap, but a big week of prizes does consume supply.
* The leaderboard and the squad boards are computed from the ledger with a short cache. That is right for hundreds of thousands of players; at tens of millions they need a precomputed table (see `docs/SCALING.md`).
