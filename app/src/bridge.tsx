// The wallet inside the Egg game. The game (public/game/, plain JS in the eggapp design) is the one interface; this module runs the
// same wallet as the old wallet screens (keys in Telegram's storage, the account link, signing on the device) without a screen of its
// own and exposes it as window.EggWallet. The rare flows that need the wallet's own screens (entering a secret phrase, Keys & Backup)
// open as an overlay in a shadow root, so the two stylesheets never meet.
import './polyfill';
import { Address } from '@ton/core';
import QRCode from 'qrcode';
import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import tokensCss from './styles/tokens.css?inline';
import appCss from './styles/app.css?inline';
import { api } from './api/server';
import { eggClaim, eggTransfer, parseAddress, tonTransfer, TON_FEE_RESERVE, USERNAME_EGG_FORWARD, USERNAME_RE } from './chain/actions';
import { readEgg } from './chain/egg';
import { loadVerifiedEntitlement } from './chain/entitlement';
import { askForGas } from './chain/gas';
import { readSft, sftClaim, sftTransfer, SftState, spendable, TON_FOR_CLAIM, TON_FOR_TRANSFER } from './chain/sft';
import { cfg, endpoints } from './config';
import { applyRemoteConfig } from './lib/remoteConfig';
import { parseUnits } from './lib/format';
import { NeedTonError } from './provider/tg';
import { Restore } from './screens/Restore';
import { SettingsPage } from './screens/Settings';
import { useWallet, WalletProvider } from './state/wallet';
import { ToastProvider } from './ui/toast';
import { Attach } from '@egg/sdk';

type Asset = 'EGG' | 'TON' | 2 | 3 | 4;
interface Resolved { address: string; friendly: string; label: string; prepared: boolean }

const friendly = (a: Address) => a.toString({ bounceable: false, testOnly: cfg.network === 'testnet' });
const str = (v: bigint) => v.toString();

/** Shadow-root CSS: the wallet's stylesheets with :root and body moved onto the host. */
const shadowCss = (css: string) => css
  .replace(/:root\[data-theme='dark'\]/g, ":host([data-theme='dark'])")
  .replace(/:root:not\(\[data-theme\]\)/g, ':host(:not([data-theme]))')
  .replace(/:root/g, ':host')
  .replace(/html, body, #root/g, '.wroot')
  .replace(/(^|\n)body\s*\{/g, '$1.wroot {');

function Bridge({ host }: { host: HTMLElement }) {
  const w = useWallet();
  const [overlay, setOverlay] = useState<null | 'settings'>(null);
  const [sft, setSft] = useState<SftState | null>(null);
  const sftBusy = useRef(false);
  const ref = useRef({ w, sft });
  ref.current = { w, sft };

  const loadSft = async () => {
    const p = ref.current.w.provider;
    if (!p || sftBusy.current || !api.available()) return null;
    sftBusy.current = true;
    try {
      const s = await readSft(p.address);
      setSft(s);
      return s;
    } catch {
      return null;
    } finally {
      sftBusy.current = false;
    }
  };
  useEffect(() => {
    if (w.phase !== 'ready') return;
    void loadSft();
    const t = setInterval(() => { if (!document.hidden) void loadSft(); }, 60_000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [w.phase, w.provider]);

  const showOverlay = overlay !== null || w.phase === 'needs-phrase' || w.phase === 'adopting' || w.phase === 'offline';
  useEffect(() => { host.style.pointerEvents = showOverlay ? 'auto' : 'none'; host.style.visibility = showOverlay ? 'visible' : 'hidden'; }, [showOverlay, host]);

  // ---- the state the game renders --------------------------------------------------------------------------
  const state = () => {
    const { w, sft } = ref.current;
    const d = w.data;
    const onchain = d.egg?.balance ?? 0n;
    return {
      phase: w.phase,
      address: w.provider ? friendly(w.provider.address) : null,
      raw: w.provider ? w.provider.address.toRawString() : null,
      network: cfg.network,
      // our own explorer: it reads the rare eggs (SFT), which Tonviewer can not show; it links on to Tonviewer for everything else
      explorer: w.provider ? `${location.origin}/explorer/#/address/${encodeURIComponent(friendly(w.provider.address))}` : null,
      tonviewer: w.provider ? `${endpoints.explorer}/${friendly(w.provider.address)}` : null,
      loading: d.loading,
      ton: str(d.ton),
      egg: { onchain: str(onchain), ready: str(d.ready), accruing: str(d.accruing), total: str(onchain + d.ready + d.accruing) },
      sft: sft ? {
        ready: sft.reply.ready, reason: sft.reply.reason, wallet: friendly(sft.wallet),
        kinds: sft.reply.kinds.map((k) => {
          const signed = BigInt(sft.reply.claim?.amounts[String(k.id)] ?? '0');
          const earned = BigInt(k.earned);
          return { id: k.id, key: k.key, name: k.name, emoji: k.emoji, decimals: k.decimals, onchain: str(sft.balances.get(k.id) ?? 0n), unclaimed: str(sft.unclaimed.get(k.id) ?? 0n), pending: str(earned > signed ? earned - signed : 0n), spendable: str(spendable(sft, k.id)) };
        }),
      } : null,
      activity: d.activity.slice(0, 30).map((a) => ({ ...a, amount: str(a.amount) })),
    };
  };
  useEffect(() => { window.dispatchEvent(new CustomEvent('eggwallet', { detail: state() })); });

  // ---- actions --------------------------------------------------------------------------------------------
  const provider = () => {
    const p = ref.current.w.provider;
    if (!p || ref.current.w.phase !== 'ready') throw new Error('wallet-not-ready');
    return p;
  };

  /** @username → their wallet (or the one prepared for them); an address → itself. */
  const resolve = async (to: string): Promise<Resolved> => {
    const t = to.trim();
    if (USERNAME_RE.test(t)) {
      if (!api.available()) throw new Error('username-needs-telegram');
      const r = await api.walletFor(t);
      const a = Address.parseRaw(r.address);
      return { address: a.toRawString(), friendly: friendly(a), label: '@' + t.replace(/^@/, '').toLowerCase(), prepared: !r.ready };
    }
    const p = parseAddress(t);
    if (!p) throw new Error('bad-address');
    if (p.testOnly && cfg.network !== 'testnet') throw new Error('testnet-address');
    return { address: p.address.toRawString(), friendly: friendly(p.address), label: friendly(p.address), prepared: false };
  };

  /** Sends; a wallet without enough TON for the fee answers need-ton (the player tops up from Receive: the bot pays no fees). */
  const withGas = async (need: bigint, f: () => Promise<void>, retried = false): Promise<void> => {
    const p = provider();
    try {
      await f();
    } catch (e) {
      if (e instanceof NeedTonError && !retried && (await askForGas(p, need))) return withGas(need, f, true);
      throw e instanceof NeedTonError ? new Error('need-ton') : e;
    }
  };

  const send = async (p: { asset: Asset; to: string; amount: string; comment?: string }) => {
    const prov = provider();
    const dest = await resolve(p.to);
    const to = Address.parseRaw(dest.address);
    if (to.equals(prov.address)) throw new Error('self');
    const note = p.comment?.trim() || undefined;
    const { data, masterAddress } = ref.current.w;
    if (p.asset === 'TON') {
      const amount = parseUnits(p.amount, 9);
      if (!amount || amount <= 0n) throw new Error('bad-amount');
      if (amount > (data.ton > TON_FEE_RESERVE ? data.ton - TON_FEE_RESERVE : 0n)) throw new Error('insufficient');
      await prov.send(tonTransfer({ to: { address: to, bounceable: false, testOnly: false }, amount, comment: note }));
    } else if (p.asset === 'EGG') {
      if (!masterAddress) throw new Error('egg-not-configured');
      const amount = parseUnits(p.amount, 9);
      if (!amount || amount <= 0n) throw new Error('bad-amount');
      if (amount > (data.egg?.balance ?? 0n) + data.ready) throw new Error('insufficient');
      const forwardTon = dest.prepared ? USERNAME_EGG_FORWARD : undefined;
      await withGas(Attach.claimAndSend, async () => {
        if (data.ready > 0n) {
          const v = await loadVerifiedEntitlement(prov, masterAddress, data.me?.address === prov.address.toRawString());
          if (v.cumulative > v.state.claimed) {
            return prov.send(eggClaim({ state: v.state, cumulative: v.cumulative, proof: v.proof, root: v.root, init: v.init.init, thenSend: { owner: prov.address, to, amount, comment: note, forwardTon } }));
          }
          return prov.send(eggTransfer({ owner: prov.address, state: v.state, to, amount, comment: note, forwardTon }));
        }
        const state = await readEgg(masterAddress, prov.address);
        return prov.send(eggTransfer({ owner: prov.address, state, to, amount, comment: note, forwardTon }));
      });
    } else {
      const s = (await loadSft()) ?? ref.current.sft;
      if (!s) throw new Error('sft-unavailable');
      const k = s.reply.kinds.find((x) => x.id === p.asset);
      if (!k) throw new Error('bad-kind');
      const amount = parseUnits(p.amount, k.decimals);
      if (!amount || amount <= 0n) throw new Error('bad-amount');
      if (amount > spendable(s, k.id)) throw new Error('insufficient');
      await withGas(s.unclaimed.size ? TON_FOR_CLAIM : TON_FOR_TRANSFER, () => prov.send(sftTransfer({ s, owner: prov.address, kind: k.id, amount, to, comment: note, forwardTon: dest.prepared ? USERNAME_EGG_FORWARD : undefined })));
    }
    setTimeout(() => { void ref.current.w.refresh(); void loadSft(); }, 6000);
    return { to: dest };
  };

  /** "Get eggs": everything the game committed for this player lands in the wallet — EGG and every rare kind. */
  const claim = async () => {
    const prov = provider();
    const { data, masterAddress } = ref.current.w;
    let did = 0;
    if (masterAddress && data.ready > 0n) {
      await withGas(Attach.claim, async () => {
        const v = await loadVerifiedEntitlement(prov, masterAddress, data.me?.address === prov.address.toRawString());
        if (v.cumulative <= v.state.claimed) return;
        await prov.send(eggClaim({ state: v.state, cumulative: v.cumulative, proof: v.proof, root: v.root, init: v.init.init }));
        did++;
      });
    }
    const s = (await loadSft()) ?? ref.current.sft;
    if (s && s.unclaimed.size) {
      if (did) await new Promise((r) => setTimeout(r, 4000)); // the wallet's seqno moves with the first request
      await withGas(TON_FOR_CLAIM, () => prov.send(sftClaim(s, prov.address)));
      did++;
    }
    if (!did) throw new Error('nothing-to-claim');
    setTimeout(() => { void ref.current.w.refresh(); void loadSft(); }, 6000);
    return { requests: did };
  };

  useEffect(() => {
    (window as unknown as { EggWallet: unknown }).EggWallet = {
      state,
      refresh: async () => { await ref.current.w.refresh(); await loadSft(); return state(); },
      resolve,
      send,
      claim,
      qr: (text: string) => QRCode.toString(text, { type: 'svg', margin: 0, errorCorrectionLevel: 'M', color: { dark: '#000000', light: '#0000' } }),
      open: (what: 'settings') => setOverlay(what),
      fees: { egg: str(Attach.claimAndSend), ton: '10000000', sft: str(TON_FOR_CLAIM) },
    };
    window.dispatchEvent(new CustomEvent('eggwallet-ready', { detail: state() }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!showOverlay) return null;
  return (
    <div className="app">
      {w.phase === 'needs-phrase' && <Restore />}
      {w.phase === 'adopting' && <div className="screen" style={{ textAlign: 'center', paddingTop: 80 }}><h2>Setting up your wallet</h2><p className="hint">Someone already sent you something. It is being moved into a wallet only you hold the key to.</p></div>}
      {w.phase === 'offline' && (
        <div className="screen" style={{ textAlign: 'center', paddingTop: 80 }}>
          <h2 style={{ margin: 0 }}>Can’t reach Telegram</h2>
          <p className="hint" style={{ margin: '10px auto 18px', maxWidth: 300 }}>Your wallet is looked up before anything is created, so it can never be duplicated.</p>
          <button className="btn" onClick={w.retryBoot}>Try again</button>
        </div>
      )}
      {w.phase === 'ready' && overlay === 'settings' && <SettingsPage onClose={() => setOverlay(null)} />}
    </div>
  );
}

function mount() {
  const host = document.createElement('div');
  host.id = 'egg-wallet';
  host.style.cssText = 'position:fixed;inset:0;z-index:2147483000;visibility:hidden;pointer-events:none;overflow:auto';
  const tg = (window as unknown as { Telegram?: { WebApp?: { colorScheme?: string } } }).Telegram?.WebApp;
  host.dataset.theme = tg?.colorScheme === 'light' ? 'light' : 'dark';
  document.body.appendChild(host);
  const shadow = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = shadowCss(tokensCss + '\n' + appCss) + '\n.wroot{min-height:100%;background:var(--bg)}';
  shadow.appendChild(style);
  const root = document.createElement('div');
  root.className = 'wroot';
  shadow.appendChild(root);
  createRoot(root).render(
    <React.StrictMode>
      <ToastProvider>
        <WalletProvider>
          <Bridge host={host} />
        </WalletProvider>
      </ToastProvider>
    </React.StrictMode>,
  );
}

void applyRemoteConfig().finally(mount);
