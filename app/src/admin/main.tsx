import '../polyfill';
import React from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/onest';
import { applyRemoteConfig } from '../lib/remoteConfig';
import { bootTelegram } from '../lib/tg';
import { WalletProvider } from '../state/wallet';
import { ToastProvider } from '../ui/toast';
import '../styles/tokens.css';
import '../styles/app.css';
import './admin.css';
import { TonConnectUIProvider } from '@tonconnect/ui-react';
import { cfg } from '../config';
import { Admin } from './Admin';

bootTelegram();
void applyRemoteConfig().finally(() =>
  createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      {/* the owner's own wallet (Tonkeeper, MyTonWallet, Telegram Wallet…) signs the token's admin messages */}
      <TonConnectUIProvider manifestUrl={`${location.origin}/tonconnect-manifest.json`} actionsConfiguration={{ twaReturnUrl: `https://t.me/${cfg.bot}` }} language="ru">
        <ToastProvider>
          <WalletProvider>
            <Admin />
          </WalletProvider>
        </ToastProvider>
      </TonConnectUIProvider>
    </React.StrictMode>,
  ),
);
