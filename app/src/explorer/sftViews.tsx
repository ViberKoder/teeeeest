import { Address } from '@ton/core';
import { SftMsg } from '@egg/sdk';
import { useEffect, useMemo, useState } from 'react';
import { endpoints } from '../config';
import {
  eventsOf, indexSft, ownerOfWallet, readOwnerWallet, readSftMinter, readTrace, SftEvent, SftIndex, SftKind, SftMinter, sftMinterAddress, SftWallet,
  Trace, TraceNode, Tx, units,
} from './sft';
import { Addr, ago, Card, Empty, friendly, short } from './ui';

// ---------------------------------------------------------------- loading (once per page, shared by every view)

let minterP: Promise<SftMinter | null> | null = null;
let indexP: Promise<SftIndex> | null = null;
const progress = { found: 0, subs: new Set<(n: number) => void>() };

export function loadMinter(): Promise<SftMinter | null> {
  const a = sftMinterAddress();
  if (!a) return Promise.resolve(null);
  minterP ??= readSftMinter(a).catch((e) => { minterP = null; throw e; });
  return minterP;
}

function loadIndex(m: SftMinter): Promise<SftIndex> {
  indexP ??= indexSft(m, (n) => { progress.found = n; progress.subs.forEach((f) => f(n)); })
    .then(async (ix) => {
      // kinds registered on-chain that the explorer did not know about yet
      const missing = ix.kindIds.filter((id) => !m.kinds.some((k) => k.id === id));
      if (missing.length) { const more = await readSftMinter(m.address, ix.kindIds).catch(() => null); if (more) m.kinds = more.kinds; }
      return ix;
    })
    .catch((e) => { indexP = null; throw e; });
  return indexP;
}

function useMinter() {
  const [m, setM] = useState<SftMinter | null | undefined>(undefined);
  const [err, setErr] = useState('');
  useEffect(() => { void loadMinter().then(setM).catch(() => setErr('Could not read the SFT minter. The blockchain API is busy, try again in a minute.')); }, []);
  return { m, err };
}

function useIndex(m: SftMinter | null | undefined) {
  const [ix, setIx] = useState<SftIndex | null>(null);
  const [found, setFound] = useState(progress.found);
  const [err, setErr] = useState('');
  useEffect(() => {
    if (!m) return;
    progress.subs.add(setFound);
    void loadIndex(m).then(setIx).catch(() => setErr('The blockchain API is busy, could not walk all wallets. Reload in a minute.'));
    return () => { progress.subs.delete(setFound); };
  }, [m]);
  return { ix, found, err };
}

// ---------------------------------------------------------------- small pieces

const kindOf = (m: SftMinter, id: number) => m.kinds.find((k) => k.id === id);

export function KindIcon({ k, size = 22 }: { k?: SftKind; size?: number }) {
  if (!k) return <span className="kicon" style={{ width: size, height: size }}>🥚</span>;
  return k.image
    ? <img className="kicon" src={k.image} alt="" width={size} height={size} />
    : <span className="kicon" style={{ width: size, height: size, fontSize: size * 0.8 }}>{k.emoji}</span>;
}

export function Amt({ m, id, v, sign = '' }: { m: SftMinter; id: number; v: bigint; sign?: string }) {
  const k = kindOf(m, id);
  return <span className="amt"><KindIcon k={k} size={18} /><b>{sign}{units(v, k?.decimals ?? 0)}</b> <span className="muted">{k?.symbol ?? `#${id}`}</span></span>;
}

const txLink = (h: string) => `#/tx/${h}`;
const tonviewer = (h: string) => `${endpoints.explorer}/transaction/${h}`;

function EventRow({ e, m, me }: { e: SftEvent; m: SftMinter; me?: string }) {
  let what: JSX.Element;
  let amount: JSX.Element;
  if (e.type === 'transfer') {
    const out = me && e.from === me;
    const into = me && e.to === me;
    what = e.from
      ? <span>{out ? 'Sent to' : into ? 'Received from' : null} {out ? <Addr a={e.to} /> : into ? <Addr a={e.from} /> : <><Addr a={e.from} /> → <Addr a={e.to} /></>}{e.comment ? <em className="cmt"> “{e.comment}”</em> : null}</span>
      : <span>Minted to <Addr a={e.to} /></span>;
    amount = <Amt m={m} id={e.kindId} v={e.amount} sign={out ? '−' : '+'} />;
  } else if (e.type === 'claim') {
    what = <span><i className="tag ok">claim</i> {me ? 'Claimed' : <><Addr a={e.owner} /> claimed</>} what the game signed</span>;
    amount = <span className="amts">{[...e.amounts].map(([id, v]) => <Amt key={id} m={m} id={id} v={v} sign="+" />)}</span>;
  } else if (e.type === 'burn') {
    what = <span><i className="tag warn">burn</i> <Addr a={e.owner} /> burned</span>;
    amount = <Amt m={m} id={e.kindId} v={e.amount} sign="−" />;
  } else {
    const k = kindOf(m, e.kindId);
    what = <span><i className="tag wait">new kind</i> {e.name} registered{e.maxSupply ? `, cap ${units(e.maxSupply, k?.decimals ?? 0)}` : ', no cap'}</span>;
    amount = <KindIcon k={k} />;
  }
  return (
    <a className="tr ev" href={txLink(e.tx.hash)}>
      <span className="muted">{ago(e.tx.now)}</span>
      <span className="what">{what}</span>
      <span className="r">{amount}</span>
    </a>
  );
}

// ---------------------------------------------------------------- the token page

export function SftView() {
  const { m, err } = useMinter();
  const { ix, found, err: ixErr } = useIndex(m);
  const [kind, setKind] = useState<number | 0>(0);
  const [page, setPage] = useState(0);
  const ownerOf = useMemo(() => { const map = new Map(ix?.wallets.map((w) => [w.address, w.owner])); return (a: string) => map.get(a) ?? null; }, [ix]);
  const events = useMemo(() => (ix && m ? eventsOf(ix.txs, ownerOf, m.address) : []), [ix, m, ownerOf]);

  if (err) return <Card title="Rare eggs"><Empty>{err}</Empty></Card>;
  if (m === null) return <Card title="Rare eggs"><Empty>No SFT minter is set for this network.</Empty></Card>;
  if (!m) return <Card title="Rare eggs"><Empty>Reading the minter…</Empty></Card>;

  const holdersOf = (id: number) => ix?.wallets.filter((w) => (w.balances.get(id) ?? 0n) > 0n).length;
  const holders = (ix?.wallets ?? [])
    .filter((w) => (kind ? (w.balances.get(kind) ?? 0n) > 0n : [...w.balances.values()].some((v) => v > 0n)))
    .sort((a, b) => {
      // the rarest kind first, then the next one
      const ids = kind ? [kind] : [...m.kinds].sort((x, y) => (x.maxSupply && y.maxSupply ? (x.maxSupply < y.maxSupply ? -1 : 1) : 0)).map((k) => k.id);
      for (const id of ids) { const d = (b.balances.get(id) ?? 0n) - (a.balances.get(id) ?? 0n); if (d) return d > 0n ? 1 : -1; }
      return 0;
    });
  const PER = 25;

  return (
    <div className="stackv">
      <Card title="Rare eggs on TON" right={<a className="link" href={`${endpoints.explorer}/${friendly(m.address.toRawString())}`} target="_blank" rel="noreferrer">Minter ↗</a>}>
        <p className="lead">Every kind of egg is a token of <b>one contract</b>. A player has one wallet for all kinds, and it holds a balance per kind. Eggs earned in the game are signed by the bot and land in that wallet with the player’s first transfer: no separate claim, the contract checks the signature and the cap itself.</p>
        <div className="kinds">
          {m.kinds.map((k) => {
            const pct = k.maxSupply > 0n ? Number((k.totalSupply * 1_000_000n) / k.maxSupply) / 10_000 : 0;
            return (
              <button key={k.id} type="button" className={`kind ${kind === k.id ? 'on' : ''}`} style={{ ['--kc' as string]: k.color }} onClick={() => { setKind(kind === k.id ? 0 : k.id); setPage(0); }}>
                <KindIcon k={k} size={52} />
                <div className="kn"><b>{k.name}</b><span>{k.symbol} · id {k.id}{k.soulbound ? ' · soulbound' : ''}</span></div>
                <div className="ks"><span>In circulation</span><b>{units(k.totalSupply, k.decimals)}</b></div>
                <div className="ks"><span>Cap</span><b>{k.maxSupply ? units(k.maxSupply, k.decimals) : '∞'}</b></div>
                {k.maxSupply > 0n && <em className="pbar"><i style={{ width: `${Math.max(k.totalSupply > 0n ? 1 : 0, Math.min(100, pct))}%` }} /></em>}
                <div className="ks"><span>Holders</span><b>{ix ? holdersOf(k.id) : '…'}</b></div>
              </button>
            );
          })}
        </div>
        <div className="kv"><span>Minter</span><b className="mono">{friendly(m.address.toRawString())}</b></div>
        <div className="kv"><span>Admin</span><b>{m.state.admin ? <Addr a={m.state.admin.toRawString()} n={7} /> : 'none (dropped for good)'}</b></div>
        <div className="kv"><span>Signing key (cold, part of every wallet address)</span><b className="mono">{m.state.certKey.slice(0, 10)}…{m.state.certKey.slice(-6)}</b></div>
        <div className="kv"><span>Conversions between kinds</span><b>{m.state.convertEnabled ? 'on' : 'off'}</b></div>
      </Card>

      <Card title={kind ? `${kindOf(m, kind)?.name} holders` : 'Holders'} right={<span className="muted">{ix ? `${holders.length.toLocaleString('en')} wallets${ix.complete ? '' : ' (first 3000)'}` : `walking the chain… ${found} wallets found`}</span>}>
        <div className="table">
          <div className="tr th hold"><span>#</span><span>Owner</span><span className="r">Balances</span></div>
          {holders.slice(page * PER, page * PER + PER).map((w, i) => (
            <div key={w.address} className="tr hold">
              <span className="rk">{page * PER + i + 1}</span>
              <span><Addr a={w.owner} n={7} /></span>
              <span className="r amts">{m.kinds.filter((k) => (w.balances.get(k.id) ?? 0n) > 0n && (!kind || k.id === kind)).map((k) => <Amt key={k.id} m={m} id={k.id} v={w.balances.get(k.id)!} />)}</span>
            </div>
          ))}
          {ix && holders.length === 0 && <Empty>No one holds {kind ? 'this kind' : 'rare eggs'} on-chain yet. Eggs move on-chain with a player’s first send.</Empty>}
          {!ix && <Empty>{ixErr || 'Following every transfer from the minter…'}</Empty>}
        </div>
        {holders.length > PER && (
          <div className="pager">
            <button disabled={page === 0} onClick={() => setPage(page - 1)}>← Back</button>
            <span>Page {page + 1}</span>
            <button disabled={(page + 1) * PER >= holders.length} onClick={() => setPage(page + 1)}>Next →</button>
          </div>
        )}
      </Card>

      <Card title="Activity" right={<span className="muted">transfers, claims and burns, decoded</span>}>
        <div className="table">
          {events.slice(0, 60).map((e) => <EventRow key={`${e.tx.hash}-${e.type}`} e={e} m={m} />)}
          {ix && events.length === 0 && <Empty>Nothing yet.</Empty>}
          {!ix && <Empty>Loading…</Empty>}
        </div>
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------- one player (a card on the address page)

export function SftAddressCard({ address }: { address: Address }) {
  const { m } = useMinter();
  const [st, setSt] = useState<{ wallet: SftWallet; txs: Tx[]; walletOf?: string | null } | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    if (!m) return;
    setSt(null); setErr(false);
    void (async () => {
      // the address may itself be an SFT wallet: then show its owner
      const owner = await ownerOfWallet(address, m);
      const r = await readOwnerWallet(owner ? Address.parseRaw(owner) : address, m);
      setSt({ ...r, walletOf: owner });
    })().catch(() => setErr(true));
  }, [m, address]);
  if (!m) return null;
  const me = st?.wallet.owner;
  const events = st ? eventsOf(st.txs, (a) => (a === st.wallet.address ? st.wallet.owner : null), m.address) : [];
  // a transfer out is seen on this wallet as `transfer` in and `internal_transfer` out; the recipient's owner is in the transfer
  const sent: SftEvent[] = st
    ? st.txs.filter((t) => t.ok && t.account === st.wallet.address).flatMap((t) => {
      const s = t.in?.sft as SftMsg | null;
      if (s?.op !== 'transfer') return [];
      return t.outs.filter((o) => o.sft?.op === 'internal_transfer').map((o) => {
        const it = o.sft as Extract<SftMsg, { op: 'internal_transfer' }>;
        return { type: 'transfer' as const, tx: t, kindId: it.kindId, amount: it.amount, from: st.wallet.owner, to: s.to.toRawString(), comment: s.comment };
      });
    })
    : [];
  const all = [...events, ...sent].sort((a, b) => (a.tx.lt === b.tx.lt ? 0 : a.tx.lt > b.tx.lt ? -1 : 1));
  const has = st && [...st.wallet.balances.values()].some((v) => v > 0n);
  return (
    <Card title="Rare eggs (SFT)" right={st?.wallet.deployed ? <a className="link" href={`#/address/${encodeURIComponent(friendly(st.wallet.address))}`} title="this owner's SFT wallet contract">wallet {short(st.wallet.address)}</a> : null}>
      {st?.walletOf && <p className="note">This address is an <b>SFT wallet contract</b>. Its owner is <Addr a={st.walletOf} n={7} />.</p>}
      {err && <Empty>The blockchain API is busy, try again in a minute.</Empty>}
      {!st && !err && <Empty>Loading…</Empty>}
      {st && (
        <>
          <div className="tiles kindtiles">
            {m.kinds.map((k) => (
              <div key={k.id} style={{ ['--kc' as string]: k.color }}>
                <KindIcon k={k} size={30} />
                <b>{units(st.wallet.balances.get(k.id) ?? 0n, k.decimals)}</b>
                <span>{k.name}</span>
              </div>
            ))}
          </div>
          {!st.wallet.deployed && <p className="note">No SFT wallet on-chain yet. It appears with the first egg sent or received; the address is already known: <span className="mono">{short(st.wallet.address, 8)}</span>.</p>}
          {st.wallet.deployed && !has && <p className="note">The wallet exists and is empty now.</p>}
          {st.wallet.claimed.size > 0 && (
            <div className="kv"><span>Claimed from the game so far</span><b className="amts">{[...st.wallet.claimed].map(([id, v]) => <Amt key={id} m={m} id={id} v={v} />)}</b></div>
          )}
          <div className="table">
            {all.map((e, i) => <EventRow key={`${e.tx.hash}-${e.type}-${i}`} e={e} m={m} me={me} />)}
            {all.length === 0 && <Empty>No rare egg moves yet.</Empty>}
          </div>
        </>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------- one transaction

const OP_TITLE: Record<string, string> = {
  transfer: 'Transfer request', transfer_batch: 'Batch transfer request', burn: 'Burn request', convert: 'Convert request',
  internal_transfer: 'Wallet → wallet', transfer_notification: 'Notification to the recipient', excesses: 'Change returned',
  burn_notification: 'Burn reported to the minter', claim_reserve: 'Claim: reserve under the cap', claim_grant: 'Claim granted',
  register_kind: 'New kind', mint_kind: 'Mint', change_metadata: 'Metadata changed', change_admin: 'Admin change',
};

function MsgDetails({ s, m }: { s: SftMsg; m: SftMinter }) {
  switch (s.op) {
    case 'transfer':
      return <><Amt m={m} id={s.kindId} v={s.amount} /> to <Addr a={s.to.toRawString()} />{s.withClaim && <i className="tag ok">+ claim inside</i>}{s.comment && <em className="cmt"> “{s.comment}”</em>}</>;
    case 'transfer_batch':
      return <><span className="amts">{[...s.items].map(([id, v]) => <Amt key={id} m={m} id={id} v={v} />)}</span> to <Addr a={s.to.toRawString()} />{s.withClaim && <i className="tag ok">+ claim inside</i>}</>;
    case 'internal_transfer':
      return <><Amt m={m} id={s.kindId} v={s.amount} /> from {s.from ? <Addr a={s.from.toRawString()} /> : 'the minter'}{s.comment && <em className="cmt"> “{s.comment}”</em>}</>;
    case 'transfer_notification':
      return <><Amt m={m} id={s.kindId} v={s.amount} /> from {s.from ? <Addr a={s.from.toRawString()} /> : 'the minter'}</>;
    case 'burn':
    case 'burn_notification':
      return <Amt m={m} id={s.kindId} v={s.amount} />;
    case 'claim_reserve':
      return <>for <Addr a={s.owner.toRawString()} />: <span className="amts">{[...s.deltas].map(([id, v]) => <Amt key={id} m={m} id={id} v={v} />)}</span></>;
    case 'claim_grant':
      return s.granted.size ? <span className="amts">{[...s.granted].map(([id, v]) => <Amt key={id} m={m} id={id} v={v} />)}</span> : <i className="tag bad">refused (cap reached)</i>;
    case 'register_kind':
      return <>{s.meta.emoji} {s.meta.name} · id {s.kindId} · cap {s.maxSupply ? units(s.maxSupply, s.decimals) : '∞'}</>;
    case 'mint_kind':
      return <><Amt m={m} id={s.kindId} v={s.amount} /> to <Addr a={s.to.toRawString()} /></>;
    case 'change_metadata':
      return <>{s.meta.name} {s.meta.symbol}</>;
    case 'change_admin':
      return <>to <Addr a={s.next.toRawString()} /></>;
    default:
      return null;
  }
}

function useLabels(trace: Trace | null, m: SftMinter | null | undefined) {
  return useMemo(() => {
    const map = new Map<string, JSX.Element>();
    if (!trace) return map;
    if (m) map.set(m.address.toRawString(), <b>SFT minter</b>);
    for (const w of trace.wallets.values()) map.set(w.address, <span>SFT wallet of <Addr a={w.owner} /></span>);
    return map;
  }, [trace, m]);
}

function TraceRow({ n, m, labels, depth, focus }: { n: TraceNode; m: SftMinter | null | undefined; labels: Map<string, JSX.Element>; depth: number; focus: string }) {
  const t = n.tx;
  const s = t.in?.sft;
  const title = s ? (s.op === 'other' ? s.name : OP_TITLE[s.op] ?? s.op) : t.in?.from === null ? 'External message (signed by the owner)' : t.in?.comment ? 'Comment' : t.in?.opcode ? `op 0x${t.in.opcode.toString(16).padStart(8, '0')}` : 'TON transfer';
  return (
    <>
      <div className={`trace-row ${t.hash === focus ? 'focus' : ''}`} style={{ ['--d' as string]: depth }}>
        <div className="tl"><i className={`dot ${t.ok ? 'ok' : 'bad'}`} /></div>
        <div className="tb">
          <div className="th1"><b>{title}</b>{t.in?.bounced && <i className="tag warn">bounced</i>}{!t.ok && <i className="tag bad">failed{t.exit !== null ? ` · exit ${t.exit}` : ''}</i>}</div>
          <div className="th2">at {labels.get(t.account) ?? <Addr a={t.account} />}{t.in && t.in.value > 0n && <span className="muted"> · {units(t.in.value, 9, 3)} TON</span>}</div>
          {s && m && s.op !== 'other' && <div className="th3"><MsgDetails s={s} m={m} /></div>}
          {t.in?.comment && <div className="th3"><em className="cmt">“{t.in.comment}”</em></div>}
        </div>
        <a className="th4 muted" href={tonviewer(t.hash)} target="_blank" rel="noreferrer">{t.hash.slice(0, 6)}… ↗</a>
      </div>
      {n.children.map((c) => <TraceRow key={c.tx.hash} n={c} m={m} labels={labels} depth={depth + 1} focus={focus} />)}
    </>
  );
}

/** What the whole trace did, in one sentence per egg move. */
function summary(trace: Trace, m: SftMinter): JSX.Element[] {
  const ownerOf = (a: string) => trace.wallets.get(a)?.owner ?? null;
  const ev = eventsOf(trace.txs, ownerOf, m.address);
  return ev.map((e, i) => {
    if (e.type === 'transfer') return <li key={i}><Amt m={m} id={e.kindId} v={e.amount} /> {e.from ? <>from <Addr a={e.from} /></> : 'minted'} to <Addr a={e.to} />{e.comment && <em className="cmt"> “{e.comment}”</em>}</li>;
    if (e.type === 'claim') return <li key={i}><Addr a={e.owner} /> claimed <span className="amts">{[...e.amounts].map(([id, v]) => <Amt key={id} m={m} id={id} v={v} />)}</span> signed by the game, inside the same request</li>;
    if (e.type === 'burn') return <li key={i}><Addr a={e.owner} /> burned <Amt m={m} id={e.kindId} v={e.amount} /></li>;
    return <li key={i}>New kind registered: {e.name}</li>;
  });
}

export function TxView({ hash }: { hash: string }) {
  const { m } = useMinter();
  const [trace, setTrace] = useState<Trace | null | undefined>(undefined);
  const [err, setErr] = useState('');
  useEffect(() => {
    if (m === undefined) return;
    setTrace(undefined); setErr('');
    void readTrace(hash, m).then(setTrace).catch(() => setErr('Could not load this transaction. Check the hash, or try again in a minute.'));
  }, [hash, m]);
  const labels = useLabels(trace ?? null, m);
  const focus = /^[0-9a-f]{64}$/i.test(hash) ? hash.toLowerCase() : '';
  const lines = trace && m ? summary(trace, m) : [];
  const start = trace?.root.tx.now;
  return (
    <div className="stackv">
      <Card title="Transaction" right={<a className="link" href={tonviewer(focus || hash)} target="_blank" rel="noreferrer">Tonviewer ↗</a>}>
        <div className="mono wrap">{hash}</div>
        {err && <Empty>{err}</Empty>}
        {trace === undefined && !err && <Empty>Loading the whole trace…</Empty>}
        {trace === null && <Empty>The indexer does not know this transaction yet. New ones appear within a few seconds.</Empty>}
        {trace && (
          <>
            <div className="kv"><span>When</span><b>{start ? `${new Date(start * 1000).toLocaleString('en')} · ${ago(start)}` : '—'}</b></div>
            <div className="kv"><span>Steps</span><b>{trace.txs.length} transactions, {trace.txs.every((t) => t.ok) ? 'all succeeded' : `${trace.txs.filter((t) => !t.ok).length} failed`}{trace.incomplete ? ' (still running)' : ''}</b></div>
            {lines.length > 0 && <div className="sum"><h4>Eggs moved</h4><ul>{lines}</ul></div>}
          </>
        )}
      </Card>
      {trace && (
        <Card title="Message by message" right={<span className="muted">decoded from the SFT standard</span>}>
          <div className="trace"><TraceRow n={trace.root} m={m} labels={labels} depth={0} focus={focus} /></div>
          {trace.txs.some((t) => !t.ok && t.in?.sft?.op === 'excesses') && <p className="hint">A failed “change returned” step is harmless: the owner’s wallet contract (Telegram Wallet, for example) does not read that message, but it is sent non-bounceable, so the leftover TON is credited anyway, and the eggs have already moved.</p>}
        </Card>
      )}
    </div>
  );
}
