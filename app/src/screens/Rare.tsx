import { Address } from '@ton/core';
import { TonConnectButton, TonConnectUIProvider, useTonAddress } from '@tonconnect/ui-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { apiErrorText, type SftKind } from '../api/server';
import { parseAddress } from '../chain/actions';
import { askForGas } from '../chain/gas';
import { readSft, sftClaim, sftTransfer, spendable, SftState, TON_FOR_CLAIM, TON_FOR_TRANSFER } from '../chain/sft';
import { cfg, endpoints } from '../config';
import { formatUnits, parseUnits, shortAddr } from '../lib/format';
import { haptic, openExternal } from '../lib/tg';
import { NeedTonError } from '../provider/tg';
import { useWallet } from '../state/wallet';
import { Burst } from '../ui/Egg';
import { MainButton, Page, Row, Section } from '../ui/native';

type Mode = 'list' | 'send' | 'working' | 'done';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const REASON: Record<string, string> = {
  'no-minter': 'The SFT token is not deployed yet. Rare eggs are safe in the game and become tokens as soon as it is.',
  'no-cert': 'The token is waiting for its owner to authorise the signing key. Your rare eggs are counted and will be claimable.',
  'cert-other-key': 'The token’s signing key is being changed. Your rare eggs are counted and will be claimable.',
  'cert-expired': 'The signing key’s certificate expired; the owner renews it. Your rare eggs are counted.',
};

/**
 * Rare eggs (golden, diamond, Cocoon) as on-chain tokens of the Egg SFT: one wallet holds every kind. "Get tokens" moves what the
 * game signed for you into it; "Send on blockchain" moves any kind to any TON address — the claim rides along when needed, so it is
 * always one request signed by your own key.
 */
function RareInner({ onClose, startSend }: { onClose: () => void; startSend?: boolean }) {
  const w = useWallet();
  const { provider, data } = w;
  const [s, setS] = useState<SftState | null>(null);
  const [loadErr, setLoadErr] = useState('');
  const [mode, setMode] = useState<Mode>('list');
  const [kind, setKind] = useState<number>(2);
  const [to, setTo] = useState('');
  const [amountStr, setAmountStr] = useState('');
  const [err, setErr] = useState('');
  const [doneText, setDoneText] = useState('');
  const external = useTonAddress(false);

  const load = useCallback(async () => {
    if (!provider) return;
    try {
      setS(await readSft(provider.address));
      setLoadErr('');
    } catch (e) {
      setLoadErr(apiErrorText(e));
    }
  }, [provider]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (startSend && s) setMode('send'); }, [startSend, s]);

  const k = s?.reply.kinds.find((x) => x.id === kind);
  const parsed = useMemo(() => (to.trim() ? parseAddress(to) : null), [to]);
  const amount = useMemo(() => (k && amountStr ? parseUnits(amountStr, k.decimals) : null), [amountStr, k]);
  if (!provider) return null;

  const owner = provider.address;
  const anyUnclaimed = Boolean(s && s.unclaimed.size > 0);
  const fmt = (v: bigint, x: SftKind) => formatUnits(v, x.decimals, x.decimals ? 2 : 0);

  const run = async (msgs: () => ReturnType<typeof sftTransfer>, need: bigint, after: (fresh: SftState) => boolean, text: string, retried = false): Promise<void> => {
    setMode('working');
    setErr('');
    try {
      if (data.ton < need) throw new NeedTonError();
      await provider.send(msgs());
      for (let i = 0; i < 30; i++) {
        await sleep(3000);
        const fresh = await readSft(owner).catch(() => null);
        if (fresh && after(fresh)) { setS(fresh); break; }
      }
      haptic.success();
      setDoneText(text);
      setMode('done');
      void w.refresh();
    } catch (e) {
      if (e instanceof NeedTonError && !retried && (await askForGas(provider, need))) return run(msgs, need, after, text, true);
      haptic.error();
      const m = e instanceof Error ? e.message : '';
      setErr(e instanceof NeedTonError ? `Your wallet needs about ${formatUnits(need, 9, 2)} TON for the network fee (most of it comes back).` : /reject|denied|cancel/i.test(m) ? 'Cancelled.' : apiErrorText(e));
      setMode(text.startsWith('Sent') ? 'send' : 'list');
    }
  };

  const getTokens = () => {
    if (!s) return;
    const before = new Map(s.unclaimed);
    const total = s.reply.kinds.filter((x) => before.has(x.id)).map((x) => `${fmt(before.get(x.id)!, x)} ${x.emoji}`).join(', ');
    void run(() => sftClaim(s, owner), TON_FOR_CLAIM, (f) => f.unclaimed.size === 0, `Claimed ${total}: they are tokens in your wallet now.`);
  };

  const send = () => {
    if (!s || !k || !amount || !parsed) return;
    const left = (s.balances.get(kind) ?? 0n) + (s.unclaimed.get(kind) ?? 0n) - amount;
    void run(
      () => sftTransfer({ s, owner, kind, amount, to: parsed.address }),
      s.unclaimed.size ? TON_FOR_CLAIM : TON_FOR_TRANSFER,
      (f) => (f.balances.get(kind) ?? 0n) <= left,
      `Sent ${amountStr} ${k.name.toLowerCase()} to ${shortAddr(parsed.address.toString({ bounceable: false, testOnly: cfg.network === 'testnet' }), 5, 5)}.`,
    );
  };

  if (mode === 'done')
    return (
      <Page onBack={() => { setMode('list'); setAmountStr(''); }} bottomSpace>
        <div className="stack center" style={{ alignItems: 'center', gap: 14, position: 'relative', paddingTop: 48, textAlign: 'center' }}>
          <Burst />
          <div style={{ fontSize: 72 }}>🪺</div>
          <h2 style={{ margin: 0 }}>Done</h2>
          <p className="hint" style={{ fontSize: 16, maxWidth: 320 }}>{doneText}</p>
          {s && <button className="btn link" onClick={() => openExternal(`${endpoints.explorer}/${s.wallet.toString({ bounceable: true, testOnly: cfg.network === 'testnet' })}`)}>View on the blockchain</button>}
        </div>
        <MainButton text="OK" onClick={() => { setMode('list'); setAmountStr(''); }} />
      </Page>
    );

  if ((mode === 'send' || (mode === 'working' && amountStr)) && s && k) {
    const max = spendable(s, kind);
    const toProblem = to.trim() && !parsed ? 'This wallet address is invalid.' : parsed && parsed.testOnly && cfg.network !== 'testnet' ? 'This is a testnet address.' : '';
    const amountProblem = amount && amount > max ? 'More than you have.' : amountStr && !amount ? 'Invalid amount.' : '';
    return (
      <Page title="Send on blockchain" onBack={mode === 'working' ? () => undefined : () => setMode('list')} bottomSpace>
        <div className="seg" style={{ margin: '4px 0 10px' }}>
          {s.reply.kinds.map((x) => (
            <button key={x.id} className={kind === x.id ? 'on' : ''} onClick={() => { setKind(x.id); setAmountStr(''); haptic.select(); }}>{x.emoji} {x.name.replace(/ egg$/i, '')}</button>
          ))}
        </div>
        <Section footer={<span className="num">You have {fmt(max, k)} {k.emoji}{s.unclaimed.get(kind) ? ` (${fmt(s.unclaimed.get(kind)!, k)} are claimed in the same request)` : ''}</span>}>
          <div className="field">
            <label>Amount</label>
            <input className="input num" inputMode="decimal" placeholder="0" value={amountStr} onChange={(e) => setAmountStr(e.target.value.replace(',', '.'))} />
          </div>
          <button className="paste" onClick={() => setAmountStr(formatUnits(max, k.decimals, k.decimals).replace(/ /g, ''))}>Max</button>
        </Section>
        <Section title="To" footer={<span>Any TON wallet. Network fee ≈ 0.02 TON, the rest of the attached TON comes back.</span>}>
          <div className="field">
            <label>TON address</label>
            <input className="input" placeholder="UQ… or EQ…" value={to} onChange={(e) => setTo(e.target.value)} autoCapitalize="none" autoCorrect="off" spellCheck={false} />
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 14px 12px', flexWrap: 'wrap' }}>
            <TonConnectButton />
            {external && <button className="paste" style={{ margin: 0 }} onClick={() => { setTo(Address.parse(external).toString({ bounceable: false, testOnly: cfg.network === 'testnet' })); haptic.tap(); }}>Send to my connected wallet</button>}
          </div>
        </Section>
        {(toProblem || amountProblem || err) && <p className="hint bad" style={{ padding: '8px 16px 0' }}>{toProblem || amountProblem || err}</p>}
        <MainButton
          text={amount && amount > 0n ? `Send ${amountStr} ${k.emoji}` : 'Enter an amount'}
          enabled={Boolean(amount && amount > 0n && parsed && !toProblem && !amountProblem)}
          loading={mode === 'working'}
          onClick={send}
        />
      </Page>
    );
  }

  return (
    <Page title="Rare eggs on-chain" onBack={mode === 'working' ? () => undefined : onClose} bottomSpace>
      {!s && !loadErr && <div className="empty">Loading…</div>}
      {loadErr && <p className="hint bad" style={{ padding: '8px 16px' }}>{loadErr} <button className="btn link" onClick={() => void load()}>Retry</button></p>}
      {s && (
        <>
          <Section title="Your SFT wallet" footer={<span className="num">{shortAddr(s.wallet.toString({ bounceable: true, testOnly: cfg.network === 'testnet' }), 6, 6)} · one wallet for every kind</span>}>
            {s.reply.kinds.map((x) => {
              const on = s.balances.get(x.id) ?? 0n;
              const ready = s.unclaimed.get(x.id) ?? 0n;
              const earned = BigInt(x.earned);
              const signed = BigInt(s.reply.claim?.amounts[String(x.id)] ?? '0');
              const pending = earned > signed ? earned - signed : 0n;
              return (
                <Row key={x.id} icon={<span style={{ fontSize: 22 }}>{x.emoji}</span>} title={x.name}
                  subtitle={<span className="num">{ready > 0n ? `+${fmt(ready, x)} ready to claim` : pending > 0n ? `+${fmt(pending, x)} being signed` : 'on-chain'}</span>}
                  trailing={<span className="num">{fmt(on, x)}</span>} />
              );
            })}
          </Section>
          {!s.reply.ready && s.reply.reason && <p className="hint" style={{ padding: '0 16px' }}>{REASON[s.reply.reason] ?? s.reply.reason}</p>}
          {err && <p className="hint bad" style={{ padding: '0 16px' }}>{err}</p>}
          <div className="duo">
            <button disabled={!anyUnclaimed || mode === 'working'} onClick={() => { haptic.tap(); getTokens(); }}><span>🪺</span><b>Get tokens</b><i>{anyUnclaimed ? 'Move what you hatched into your wallet' : 'Nothing new to claim'}</i></button>
            <button disabled={mode === 'working'} onClick={() => { haptic.tap(); setMode('send'); }}><span>⛓</span><b>Send on blockchain</b><i>Any kind to any TON address</i></button>
          </div>
          <p className="hint" style={{ padding: '6px 16px' }}>Rare eggs are separate tokens of one SFT contract. The game signs what you hatched; your own wallet checks the signature and the proof on-chain, so nobody can take it back.</p>
          {mode === 'working' && <MainButton text="Working…" onClick={() => undefined} loading />}
        </>
      )}
    </Page>
  );
}

export function RarePage(props: { onClose: () => void; startSend?: boolean }) {
  return (
    <TonConnectUIProvider manifestUrl={`${location.origin}/tonconnect-manifest.json`} actionsConfiguration={{ twaReturnUrl: `https://t.me/${cfg.bot}` }}>
      <RareInner {...props} />
    </TonConnectUIProvider>
  );
}
