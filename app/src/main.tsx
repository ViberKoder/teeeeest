import './polyfill';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { bootTelegram } from './lib/tg';
import { applyRemoteConfig } from './lib/remoteConfig';
import { WalletProvider } from './state/wallet';
import { ToastProvider } from './ui/toast';
import '@fontsource-variable/onest';
import './styles/tokens.css';
import './styles/app.css';

// The Egg game (public/game/) is the front door of the Mini App: the bot's "startapp" links land here, on the root, and go on to
// the game. The wallet itself opens with ?wallet (the game's Wallet button), with a send link, or with a claim/send start parameter.
const q = new URLSearchParams(location.search);
const sp: string = (window as unknown as { Telegram?: { WebApp?: { initDataUnsafe?: { start_param?: string } } } }).Telegram?.WebApp?.initDataUnsafe?.start_param ?? '';
// one interface: everything opens the game, which has the wallet inside (Send / Receive). ?wallet=1 keeps the old screens reachable.
const toGame = !q.has('wallet');
if (toGame) {
  const w = q.has('send') ? 'send' : /^(send|claim|wallet)/.test(sp) ? (sp.startsWith('send') ? 'send' : 'recv') : '';
  if (w && !q.has('w')) q.set('w', w);
  const qs = q.toString();
  location.replace('/game/index.html' + (qs ? '?' + qs : '') + location.hash);
}

if (!toGame) bootTelegram();

// Fixtures live in their own module; with VITE_DEMO unset the branch is dead code and no chunk is emitted.
const Demo = import.meta.env.VITE_DEMO === '1' ? React.lazy(() => import('./demo')) : null;

if (!toGame) void applyRemoteConfig().finally(() =>
  createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ToastProvider>
      <WalletProvider>
        <App />
        {Demo && (
          <React.Suspense fallback={null}>
            <Demo />
          </React.Suspense>
        )}
      </WalletProvider>
    </ToastProvider>
  </React.StrictMode>,
),
);
