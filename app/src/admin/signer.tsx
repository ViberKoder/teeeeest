// Who signs the token's admin messages: the owner's own wallet through TonConnect (Tonkeeper, MyTonWallet, Telegram Wallet…),
// or the in-app wallet. The contract only checks the sender address, so the wallet that is the token's admin must sign.
import { Address, beginCell, storeStateInit } from '@ton/core';
import { CHAIN, TonConnectButton, useTonConnectUI, useTonWallet } from '@tonconnect/ui-react';
import { useMemo } from 'react';
import { cfg } from '../config';
import type { OutMessage } from '../provider/types';
import { useWallet } from '../state/wallet';

export interface Signer {
  kind: 'tonconnect' | 'app';
  address: Address;
  send(messages: OutMessage[]): Promise<void>;
}

const testnet = cfg.network === 'testnet';
export const fmtAddr = (a: Address | null | undefined) => (a ? a.toString({ bounceable: false, testOnly: testnet }) : '—');

/** The TonConnect wallet when one is connected, else the in-app wallet when it is open, else null. */
export function useSigner(): Signer | null {
  const [tc] = useTonConnectUI();
  const wallet = useTonWallet();
  const w = useWallet();
  return useMemo(() => {
    if (wallet) {
      return {
        kind: 'tonconnect' as const,
        address: Address.parse(wallet.account.address),
        async send(messages: OutMessage[]) {
          if (wallet.account.chain !== (testnet ? CHAIN.TESTNET : CHAIN.MAINNET)) throw new Error(`Кошелёк подключён к другой сети: нужна ${cfg.network}`);
          await tc.sendTransaction({
            validUntil: Math.floor(Date.now() / 1000) + 300,
            network: testnet ? CHAIN.TESTNET : CHAIN.MAINNET,
            messages: messages.map((m) => ({
              address: m.to.toString({ bounceable: m.bounce, testOnly: testnet }),
              amount: m.value.toString(),
              payload: m.body?.toBoc().toString('base64'),
              stateInit: m.init ? beginCell().store(storeStateInit(m.init)).endCell().toBoc().toString('base64') : undefined,
            })),
          });
        },
      };
    }
    if (w.phase === 'ready' && w.provider) {
      const p = w.provider;
      return { kind: 'app' as const, address: p.address, send: (m: OutMessage[]) => p.send(m) };
    }
    return null;
  }, [wallet, tc, w.phase, w.provider]);
}

/** The "connect a wallet" block shown above every on-chain section. */
export function SignerBar({ signer, admin }: { signer: Signer | null; admin?: Address | null }) {
  const isAdmin = !!signer && !!admin && admin.equals(signer.address);
  return (
    <div className="signer">
      <TonConnectButton />
      <div>
        {signer ? (
          <>
            <b>{signer.kind === 'tonconnect' ? 'Подписывает кошелёк TonConnect' : 'Подписывает кошелёк приложения'}</b>
            <span className="mono">{fmtAddr(signer.address)}</span>
            {admin !== undefined && <span className={isAdmin ? 'ok' : 'bad'}>{admin === null ? 'у токена больше нет админа' : isAdmin ? 'это админ токена ✓' : 'это НЕ админ токена'}</span>}
          </>
        ) : (
          <span className="muted">Подключите кошелёк владельца (админа токена) через TonConnect.</span>
        )}
      </div>
      <span className={`net ${testnet ? '' : 'main'}`}>{cfg.network}</span>
    </div>
  );
}
