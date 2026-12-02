// The Egg SFT-Jetton (one contract, kinds: egg, golden, diamond, cocoon): every admin operation of the minter, signed by the
// owner's wallet (TonConnect or the in-app wallet). Reads come straight from the chain, never from the bot.
import { Address, toNano, TupleItem } from '@ton/core';
import { getSecureRandomBytes, keyPairFromSeed } from '@ton/crypto';
import {
  changeMinterAdminBody, changeMinterMetadataBody, claimMinterAdminBody, dropMinterAdminBody, KIND, mintKindBody, MULTI_ADMIN_VALUE, MULTI_DEPLOY_VALUE,
  MULTI_MINT_TON, multiMetadata, multiMinterStateInit, MultiKind, MultiMinterState, MultiRecipe, multiTopUpBody, readMultiKind, readMultiMinter,
  readMultiRecipe, registerKindBody, setConvertEnabledBody, setRecipeBody, signCert, SOULBOUND_BIT, verifyCert, withdrawExcessBody,
} from '@egg/sdk';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api/server';
import { ton } from '../chain/client';
import { cfg, endpoints } from '../config';
import { parseUnits as parse } from '../lib/format';
import type { OutMessage } from '../provider/types';
import { useToast } from '../ui/toast';
import type { Overview } from './data';
import { Bar, Btn, Card, errText, Field, sleep, Stat, units } from './kit';
import { fmtAddr, Signer, SignerBar, useSigner } from './signer';

const testnet = cfg.network === 'testnet';
const toUnits = (v: string, d: number): bigint | null => { try { return parse(v.trim(), d); } catch { return null; } };
const parseAddr = (s: string): Address | null => { try { return s.trim() ? Address.parse(s.trim()) : null; } catch { return null; } };

/** The game's kinds with the caps proposed at registration (a cap can never change after it). */
const PRESETS = [
  { id: KIND.EGG, slug: 'egg', name: 'Egg', emoji: '🥚', max: '1000000000', decimals: 9 },
  { id: KIND.GOLD, slug: 'gold', name: 'Golden egg', emoji: '🌟', max: '10000000', decimals: 9 },
  { id: KIND.DIAMOND, slug: 'diamond', name: 'Diamond egg', emoji: '💎', max: '1000000', decimals: 9 },
  { id: KIND.COCOON, slug: 'cocoon', name: 'Cocoon', emoji: '🪺', max: '100000', decimals: 0 },
];

interface Chain { state: MultiMinterState; kinds: MultiKind[]; balance: bigint }

export function SftTab({ ov, reload }: { ov: Overview; reload: () => Promise<void> }) {
  const toast = useToast();
  const signer = useSigner();
  const minterRaw = ov.multi.minter;
  const minter = useMemo(() => (minterRaw ? Address.parseRaw(minterRaw) : null), [minterRaw]);
  const [c, setC] = useState<Chain | null>(null);
  const [loadErr, setLoadErr] = useState('');
  const [busy, setBusy] = useState('');
  const [revoking, setRevoking] = useState(false);

  const run = useCallback((m: string, args: TupleItem[] = []) => ton().runMethod(minter!, m, args).then((r) => r.stack), [minter]);
  const read = useCallback(async (): Promise<Chain> => {
    const state = await readMultiMinter(run);
    const ids = [...new Set([...PRESETS.map((p) => p.id), ...ov.kindIds])];
    const kinds: MultiKind[] = [];
    for (const id of ids) { const k = await readMultiKind(run, id); if (k) kinds.push(k); }
    return { state, kinds, balance: await ton().getBalance(minter!) };
  }, [run, minter, ov.kindIds]);
  const refresh = useCallback(async () => {
    if (!minter) return;
    setLoadErr('');
    try { setC(await read()); } catch (e) { setLoadErr(`Не удалось прочитать контракт: ${errText(e)}`); }
  }, [minter, read]);
  useEffect(() => { void refresh(); }, [refresh]);

  /** One transaction from the owner's wallet, then waits until the chain shows the change. */
  const send = async (label: string, messages: OutMessage[], changed: (c: Chain) => boolean) => {
    if (!signer) { toast('Подключите кошелёк'); return false; }
    setBusy(label);
    try {
      await signer.send(messages);
      toast(`${label}: отправлено, ждём сеть…`);
      for (let i = 0; i < 25; i++) {
        await sleep(4000);
        const next = await read().catch(() => null);
        if (next && changed(next)) { setC(next); toast(`${label}: готово ✓`); return true; }
      }
      toast(`${label}: в сети пока не видно — проверьте через минуту`);
      await refresh();
      return false;
    } catch (e) {
      toast(errText(e));
      return false;
    } finally {
      setBusy('');
    }
  };
  const adminMsg = (body: OutMessage['body'], value = MULTI_ADMIN_VALUE): OutMessage => ({ to: minter!, value, bounce: true, body });

  if (!minter) return <><h1>Токен SFT</h1><SignerBar signer={signer} /><SetupMinter signer={signer} ov={ov} reload={reload} /></>;
  const st = c?.state;
  const isAdmin = !!signer && !!st?.admin && st.admin.equals(signer.address);
  const isNext = !!signer && !!st?.nextAdmin && st.nextAdmin.equals(signer.address);
  const off = !isAdmin || !!busy;

  if (revoking && c) return <RevokeScreen c={c} minter={minter} signer={signer} busy={busy} onCancel={() => setRevoking(false)} onConfirm={async () => { const ok = await send('Отзыв прав', [adminMsg(dropMinterAdminBody())], (n) => n.state.admin === null); if (ok) setRevoking(false); }} />;

  return (
    <>
      <h1>Токен SFT</h1>
      <SignerBar signer={signer} admin={st ? st.admin : undefined} />
      {loadErr && <Card><p className="warn">{loadErr}</p><div className="actions"><Btn onClick={() => void refresh()}>Повторить</Btn></div></Card>}
      {!c ? !loadErr && <Card><p>Читаем контракт…</p></Card> : (
        <>
          <Card title={`${st!.metadata.name || 'Токен'} · ${st!.metadata.symbol || ''}`} right={<a className="lnk" href={`${endpoints.explorer}/${fmtAddr(minter)}`} target="_blank" rel="noreferrer">Контракт ↗</a>}>
            <div className="stats">
              <Stat k="Видов зарегистрировано" v={`${st!.kindsCount} / 48`} />
              <Stat k="Превращения" v={st!.convertEnabled ? 'включены' : 'выключены'} />
              <Stat k="TON на контракте" v={units(c.balance, 9, 3)} sub="0.1 TON остаются всегда" />
            </div>
            <div className="rows">
              <div><span>Админ</span><b className="mono">{st!.admin ? fmtAddr(st!.admin) : 'отозван — токен заморожен навсегда'}</b></div>
              <div><span>Назначенный следующий админ</span><b className="mono">{fmtAddr(st!.nextAdmin)}</b></div>
              <div><span>Холодный ключ (в адресе каждого кошелька, не меняется)</span><b className="mono">{st!.certKey.slice(0, 16)}…</b></div>
              <div><span>Адрес</span><b className="mono">{fmtAddr(minter)}</b></div>
            </div>
            <div className="actions"><Btn kind="ghost" onClick={() => void refresh()} disabled={!!busy}>Обновить</Btn>{busy && <span className="muted">{busy}: ждём подтверждения…</span>}</div>
          </Card>

          <KindsCard c={c} off={off} onSend={send} adminMsg={adminMsg} ov={ov} />
          <div className="grid2">
            <MintCard c={c} off={off} onSend={send} adminMsg={adminMsg} />
            <MetaCard st={st!} off={off} onSend={send} adminMsg={adminMsg} />
          </div>
          <RecipesCard c={c} run={run} off={off} onSend={send} adminMsg={adminMsg} />
          <div className="grid2">
            <CertCard ov={ov} st={st!} minter={minter} reload={reload} />
            <WithdrawCard c={c} off={off} onSend={send} adminMsg={adminMsg} />
          </div>
          <Card title="Права админа" className="danger-zone">
            <AdminHandover c={c} off={!!busy} isAdmin={isAdmin} isNext={isNext} onSend={send} adminMsg={adminMsg} />
            <hr />
            <h3>Отозвать права навсегда</h3>
            <p className="hint">Админ станет нулевым: никто, включая вас, больше не сможет минтить, заводить виды, менять рецепты, превращения, метаданные и выводить TON. Клеймы и переводы игроков продолжат работать.</p>
            <div className="actions"><Btn kind="danger" disabled={!isAdmin || !!busy} onClick={() => setRevoking(true)}>Отозвать права…</Btn></div>
          </Card>
          <Card title="Другой контракт">
            <ChangeMinter ov={ov} reload={reload} />
          </Card>
        </>
      )}
    </>
  );
}

type SendFn = (label: string, messages: OutMessage[], changed: (c: Chain) => boolean) => Promise<boolean>;
type MsgFn = (body: OutMessage['body'], value?: bigint) => OutMessage;

// ---------------------------------------------------------------- kinds
function KindsCard({ c, off, onSend, adminMsg, ov }: { c: Chain; off: boolean; onSend: SendFn; adminMsg: MsgFn; ov: Overview }) {
  const missing = PRESETS.filter((p) => !c.kinds.some((k) => k.id === p.id));
  const [caps, setCaps] = useState<Record<number, string>>(() => Object.fromEntries(PRESETS.map((p) => [p.id, p.max])));
  const [f, setF] = useState({ id: '', name: '', emoji: '', image: '', max: '0', decimals: '0', soulbound: false });
  const kindName = (id: number) => ov.kindNames[id] ?? PRESETS.find((p) => p.id === id)?.name ?? `#${id}`;
  const reg = (p: (typeof PRESETS)[number]) => {
    const max = toUnits(caps[p.id] ?? '0', p.decimals);
    return max === null ? null : adminMsg(registerKindBody({ kindId: p.id, maxSupply: max, decimals: p.decimals, meta: multiMetadata({ name: ov.kindNames[p.id] ?? p.name, symbol: p.slug.toUpperCase(), emoji: p.emoji, decimals: String(p.decimals) }) }));
  };
  const customId = (() => { const n = Number(f.id); return Number.isInteger(n) && n > 0 && n < SOULBOUND_BIT ? (f.soulbound ? (n | SOULBOUND_BIT) >>> 0 : n) : null; })();
  const customMax = toUnits(f.max || '0', Number(f.decimals) || 0);
  return (
    <Card title="Виды и лимиты выпуска">
      <table><thead><tr><th>ID</th><th>Вид</th><th>Выпущено</th><th>Лимит</th><th style={{ width: '22%' }} /></tr></thead><tbody>
        {c.kinds.map((k) => (
          <tr key={k.id}>
            <td className="mono">{k.id}{k.soulbound ? ' 🔒' : ''}</td>
            <td>{k.meta.emoji ?? ''} {k.meta.name ?? kindName(k.id)} <span className="muted">· {k.decimals} знаков</span></td>
            <td>{units(k.totalSupply, k.decimals, 2)}</td>
            <td>{k.maxSupply === 0n ? 'без лимита' : units(k.maxSupply, k.decimals, 0)}</td>
            <td>{k.maxSupply > 0n && <Bar value={k.totalSupply} max={k.maxSupply} />}</td>
          </tr>
        ))}
        {c.kinds.length === 0 && <tr><td colSpan={5} className="muted">Ни один вид ещё не зарегистрирован.</td></tr>}
      </tbody></table>
      <p className="hint">Выпущено = минт + клеймы + превращения − сжигания. Контракт сам не даст превысить лимит вида. Лимит задаётся один раз при регистрации и больше не меняется.</p>
      {missing.length > 0 && (
        <>
          <hr />
          <h3>Зарегистрировать виды игры</h3>
          <div className="form2">
            {missing.map((p) => (
              <Field key={p.id} label={`${p.emoji} ${kindName(p.id)} (id ${p.id}), лимит`} hint={`${p.decimals} знаков после запятой; 0 = без лимита`}>
                <input value={caps[p.id]} onChange={(e) => setCaps({ ...caps, [p.id]: e.target.value })} inputMode="decimal" />
              </Field>
            ))}
          </div>
          <div className="actions">
            <Btn disabled={off || missing.some((p) => !reg(p))} onClick={() => void onSend(`Регистрация ${missing.length} видов`, missing.slice(0, 4).map((p) => reg(p)!), (n) => missing.slice(0, 4).every((p) => n.kinds.some((k) => k.id === p.id)))}>
              Зарегистрировать {Math.min(4, missing.length)} одной транзакцией
            </Btn>
          </div>
        </>
      )}
      <hr />
      <h3>Новый вид</h3>
      <div className="form2">
        <Field label="ID вида" hint="число; у SFT до 48 видов"><input value={f.id} onChange={(e) => setF({ ...f, id: e.target.value })} inputMode="numeric" /></Field>
        <Field label="Название"><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={32} /></Field>
        <Field label="Эмодзи"><input value={f.emoji} onChange={(e) => setF({ ...f, emoji: e.target.value })} maxLength={8} /></Field>
        <Field label="Картинка (https)"><input value={f.image} onChange={(e) => setF({ ...f, image: e.target.value })} /></Field>
        <Field label="Лимит выпуска" hint="0 = без лимита. Навсегда."><input value={f.max} onChange={(e) => setF({ ...f, max: e.target.value })} inputMode="decimal" /></Field>
        <Field label="Знаков после запятой" hint="0–18"><input value={f.decimals} onChange={(e) => setF({ ...f, decimals: e.target.value })} inputMode="numeric" /></Field>
      </div>
      <label className="check"><input type="checkbox" checked={f.soulbound} onChange={(e) => setF({ ...f, soulbound: e.target.checked })} /> Soulbound (нельзя передавать, только сжечь)</label>
      <div className="actions">
        <Btn disabled={off || customId === null || customMax === null || !f.name || Number(f.decimals) > 18 || c.kinds.some((k) => k.id === customId)}
          onClick={() => void onSend('Новый вид', [adminMsg(registerKindBody({ kindId: customId!, maxSupply: customMax!, decimals: Number(f.decimals) || 0, meta: multiMetadata({ name: f.name, emoji: f.emoji, image: f.image, decimals: String(Number(f.decimals) || 0) }) }))], (n) => n.kinds.some((k) => k.id === customId))}>
          Зарегистрировать
        </Btn>
        {customId !== null && f.soulbound && <span className="muted mono">id в контракте: {customId}</span>}
      </div>
      {customId !== null && !ov.kindIds.includes(customId) && <p className="hint">Чтобы вид выпадал в игре, добавьте его с тем же ID во вкладке «Яйца».</p>}
    </Card>
  );
}

// ---------------------------------------------------------------- mint
function MintCard({ c, off, onSend, adminMsg }: { c: Chain; off: boolean; onSend: SendFn; adminMsg: MsgFn }) {
  const [f, setF] = useState({ kind: c.kinds[0]?.id ?? 1, amount: '', to: '' });
  const k = c.kinds.find((x) => x.id === Number(f.kind));
  const amount = k ? toUnits(f.amount || '0', k.decimals) : null;
  const to = parseAddr(f.to);
  const left = k && k.maxSupply > 0n ? k.maxSupply - k.totalSupply : null;
  const ok = !!k && !!to && !!amount && amount > 0n && (left === null || amount <= left);
  return (
    <Card title="Минт">
      <Field label="Вид"><select value={f.kind} onChange={(e) => setF({ ...f, kind: Number(e.target.value) })}>{c.kinds.map((x) => <option key={x.id} value={x.id}>{x.meta.emoji ?? ''} {x.meta.name ?? `#${x.id}`}</option>)}</select></Field>
      <Field label="Сколько" hint={left !== null ? `доступно до лимита: ${units(left, k!.decimals, 2)}` : undefined}><input value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} inputMode="decimal" /></Field>
      <Field label="Кому (адрес кошелька)"><input value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} placeholder="UQ…" spellCheck={false} /></Field>
      <div className="actions">
        <Btn disabled={off || !ok} onClick={() => { const before = k!.totalSupply; void onSend('Минт', [adminMsg(mintKindBody({ kindId: k!.id, amount: amount!, to: to!, tonAmount: MULTI_MINT_TON }), MULTI_MINT_TON + MULTI_ADMIN_VALUE)], (n) => (n.kinds.find((x) => x.id === k!.id)?.totalSupply ?? 0n) >= before + amount!); }}>Сминтить</Btn>
      </div>
      <p className="hint">≈0.15 TON: 0.1 уходит с токенами (разворачивает кошелёк получателя), излишек возвращается вам.</p>
    </Card>
  );
}

// ---------------------------------------------------------------- metadata
function MetaCard({ st, off, onSend, adminMsg }: { st: MultiMinterState; off: boolean; onSend: SendFn; adminMsg: MsgFn }) {
  const init = { name: st.metadata.name ?? '', symbol: st.metadata.symbol ?? '', description: st.metadata.description ?? '', image: st.metadata.image ?? '' };
  const [f, setF] = useState(init);
  const ok = !!f.name && !!f.symbol && (f.image === '' || /^https:\/\//.test(f.image));
  return (
    <Card title="Название и картинка токена">
      <Field label="Название"><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={32} /></Field>
      <Field label="Символ"><input value={f.symbol} onChange={(e) => setF({ ...f, symbol: e.target.value })} maxLength={12} /></Field>
      <Field label="Описание"><input value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} maxLength={200} /></Field>
      <Field label="Картинка (https)"><input value={f.image} onChange={(e) => setF({ ...f, image: e.target.value })} /></Field>
      <p className="hint">Картинки видов лежат рядом с приложением: <code>{location.origin}/sft/egg.png</code> (и golden, diamond, cocoon), описания по видам в <code>/sft/kind-N.json</code>. Эксплорер: <a href="/explorer/#/sft" target="_blank" rel="noreferrer">/explorer/#/sft</a>.</p>
      <div className="actions"><Btn onClick={() => setF({ ...f, image: `${location.origin}/sft/egg.png`, description: f.description || 'Eggs of the Egg game: one contract, several kinds (egg, golden, diamond, cocoon), one wallet per player with a balance per kind.' })}>Подставить картинку Egg</Btn></div>
      <div className="actions"><Btn disabled={off || !ok} onClick={() => void onSend('Метаданные', [adminMsg(changeMinterMetadataBody(multiMetadata(f)))], (n) => n.state.metadata.name === f.name && n.state.metadata.symbol === f.symbol)}>Обновить в контракте</Btn></div>
    </Card>
  );
}

// ---------------------------------------------------------------- recipes and conversion
function RecipesCard({ c, run, off, onSend, adminMsg }: { c: Chain; run: (m: string, a?: TupleItem[]) => Promise<import('@ton/core').TupleReader>; off: boolean; onSend: SendFn; adminMsg: MsgFn }) {
  const [list, setList] = useState<MultiRecipe[] | null>(null);
  const [f, setF] = useState({ id: '1', inKind: c.kinds[0]?.id ?? 1, inAmount: '100', outKind: c.kinds[1]?.id ?? 2, outAmount: '1', enabled: true });
  const load = useCallback(async () => {
    const out: MultiRecipe[] = [];
    for (let i = 1; i <= 8; i++) { const r = await readMultiRecipe(run, i).catch(() => null); if (r) out.push(r); }
    setList(out);
  }, [run]);
  const kin = c.kinds.find((k) => k.id === Number(f.inKind)), kout = c.kinds.find((k) => k.id === Number(f.outKind));
  const inA = kin ? toUnits(f.inAmount, kin.decimals) : null, outA = kout ? toUnits(f.outAmount, kout.decimals) : null;
  const rid = Number(f.id);
  const ok = Number.isInteger(rid) && rid > 0 && !!kin && !!kout && kin.id !== kout.id && !!inA && !!outA;
  const name = (id: number) => { const k = c.kinds.find((x) => x.id === id); return `${k?.meta.emoji ?? ''} ${k?.meta.name ?? `#${id}`}`; };
  return (
    <Card title="Превращения (рецепты)" right={<span className={c.state.convertEnabled ? 'ok' : 'muted'}>{c.state.convertEnabled ? 'включены' : 'выключены'}</span>}>
      <div className="actions">
        <Btn disabled={off} kind={c.state.convertEnabled ? 'ghost' : undefined} onClick={() => { const v = !c.state.convertEnabled; void onSend(v ? 'Включить превращения' : 'Выключить превращения', [adminMsg(setConvertEnabledBody(v))], (n) => n.state.convertEnabled === v); }}>
          {c.state.convertEnabled ? 'Выключить превращения' : 'Включить превращения'}
        </Btn>
        <Btn kind="ghost" onClick={() => void load()}>{list ? 'Обновить рецепты' : 'Показать рецепты 1–8'}</Btn>
      </div>
      {list && (
        <table><thead><tr><th>#</th><th>Отдаёшь</th><th>Получаешь</th><th>Статус</th></tr></thead><tbody>
          {list.map((r) => {
            const a = c.kinds.find((k) => k.id === r.inKind), b = c.kinds.find((k) => k.id === r.outKind);
            return <tr key={r.id} className={r.enabled ? '' : 'off'}><td>{r.id}</td><td>{units(r.inAmount, a?.decimals ?? 9, 2)} {name(r.inKind)}</td><td>{units(r.outAmount, b?.decimals ?? 9, 2)} {name(r.outKind)}</td><td>{r.enabled ? 'вкл' : 'выкл'}</td></tr>;
          })}
          {list.length === 0 && <tr><td colSpan={4} className="muted">Рецептов нет.</td></tr>}
        </tbody></table>
      )}
      <hr />
      <div className="form2">
        <Field label="Номер рецепта" hint="тот же номер перезапишет рецепт"><input value={f.id} onChange={(e) => setF({ ...f, id: e.target.value })} inputMode="numeric" /></Field>
        <Field label="Статус"><select value={f.enabled ? '1' : '0'} onChange={(e) => setF({ ...f, enabled: e.target.value === '1' })}><option value="1">включён</option><option value="0">выключен</option></select></Field>
        <Field label="Отдаёшь: вид"><select value={f.inKind} onChange={(e) => setF({ ...f, inKind: Number(e.target.value) })}>{c.kinds.map((k) => <option key={k.id} value={k.id}>{name(k.id)}</option>)}</select></Field>
        <Field label="Отдаёшь: сколько"><input value={f.inAmount} onChange={(e) => setF({ ...f, inAmount: e.target.value })} inputMode="decimal" /></Field>
        <Field label="Получаешь: вид"><select value={f.outKind} onChange={(e) => setF({ ...f, outKind: Number(e.target.value) })}>{c.kinds.map((k) => <option key={k.id} value={k.id}>{name(k.id)}</option>)}</select></Field>
        <Field label="Получаешь: сколько"><input value={f.outAmount} onChange={(e) => setF({ ...f, outAmount: e.target.value })} inputMode="decimal" /></Field>
      </div>
      <div className="actions"><Btn disabled={off || !ok} onClick={() => void onSend(`Рецепт #${rid}`, [adminMsg(setRecipeBody({ recipeId: rid, inKind: kin!.id, inAmount: inA!, outKind: kout!.id, outAmount: outA!, enabled: f.enabled }))], () => true).then(() => load())}>Сохранить рецепт</Btn></div>
      <p className="hint">Превращение тоже упирается в лимит выпуска вида. Рецепты можно задать заранее, пока превращения выключены.</p>
    </Card>
  );
}

// ---------------------------------------------------------------- withdraw
function WithdrawCard({ c, off, onSend, adminMsg }: { c: Chain; off: boolean; onSend: SendFn; adminMsg: MsgFn }) {
  const free = c.balance > toNano('0.11') ? c.balance - toNano('0.11') : 0n;
  const [v, setV] = useState('');
  const amt = toUnits(v || '0', 9);
  return (
    <Card title="Вывести лишние TON">
      <div className="rows"><div><span>Можно вывести</span><b>{units(free, 9, 3)} TON</b></div></div>
      <Field label="Сумма, TON"><input value={v} onChange={(e) => setV(e.target.value)} inputMode="decimal" placeholder={units(free, 9, 3)} /></Field>
      <div className="actions"><Btn kind="ghost" onClick={() => setV(units(free, 9, 3).replace(/\s/g, ''))}>Всё</Btn><Btn disabled={off || !amt || amt <= 0n || amt > free} onClick={() => void onSend('Вывод TON', [adminMsg(withdrawExcessBody(amt!))], (n) => n.balance < c.balance)}>Вывести на кошелёк админа</Btn></div>
      <p className="hint">После отзыва прав вывести TON будет нельзя: сделайте это заранее.</p>
    </Card>
  );
}

// ---------------------------------------------------------------- hot-key certificate
function CertCard({ ov, st, minter, reload }: { ov: Overview; st: MultiMinterState; minter: Address; reload: () => Promise<void> }) {
  const toast = useToast();
  const cert = ov.multi.cert;
  const [seed, setSeed] = useState('');
  const [hot, setHot] = useState(ov.publisherKey);
  const [days, setDays] = useState('30');
  const [paste, setPaste] = useState('');
  const now = Math.floor(Date.now() / 1000);
  const submit = async (c: { signerKey: string; validUntil: number; signature: string }) => {
    if (!verifyCert(c, Buffer.from(st.certKey, 'hex'), minter)) { toast('Подпись не сходится с холодным ключом контракта'); return; }
    try { const r = await api.admin<{ botKey: boolean }>({ action: 'cert.set', cert: c, certKey: st.certKey }); toast(r.botKey ? 'Сертификат сохранён ✓' : 'Сохранён, но горячий ключ не совпадает с ключом бота'); setSeed(''); await reload(); } catch (e) { toast(errText(e)); }
  };
  const signHere = () => {
    try {
      const kp = keyPairFromSeed(Buffer.from(seed.trim(), 'hex'));
      if (kp.publicKey.toString('hex') !== st.certKey) { toast('Это не холодный ключ этого контракта'); return; }
      const until = now + Math.round(Number(days) * 86400);
      void submit(signCert(kp.secretKey, Buffer.from(hot.trim(), 'hex'), until, minter));
    } catch { toast('Seed: 64 hex-символа'); }
  };
  return (
    <Card title="Горячий ключ (сертификат)">
      <div className="rows">
        <div><span>Горячий ключ</span><b className="mono">{cert ? `${cert.signerKey.slice(0, 14)}…` : 'не задан'}</b></div>
        <div><span>Действует до</span><b className={cert && cert.validUntil - now < 3 * 86400 ? 'bad' : ''}>{cert ? new Date(cert.validUntil * 1000).toLocaleString() : '—'}</b></div>
        <div><span>Совпадает с ключом бота</span><b className={cert?.signerKey === ov.publisherKey ? 'ok' : 'bad'}>{cert ? (cert.signerKey === ov.publisherKey ? 'да' : 'нет') : '—'}</b></div>
      </div>
      <p className="hint">Холодный ключ записан в контракт навсегда и подписывает горячий ключ бота на короткий срок. Смена горячего ключа = новый сертификат. Seed холодного ключа используется только в этом браузере и никуда не отправляется; надёжнее подписать на офлайн-машине и вставить JSON ниже.</p>
      <Field label="Горячий ключ (публичный, hex)"><input value={hot} onChange={(e) => setHot(e.target.value)} spellCheck={false} className="mono" /></Field>
      <div className="form2">
        <Field label="Seed холодного ключа (hex, 64)"><input type="password" value={seed} onChange={(e) => setSeed(e.target.value)} autoComplete="off" spellCheck={false} /></Field>
        <Field label="Срок, дней"><input value={days} onChange={(e) => setDays(e.target.value)} inputMode="numeric" /></Field>
      </div>
      <div className="actions"><Btn disabled={!/^[0-9a-fA-F]{64}$/.test(seed.trim()) || !/^[0-9a-fA-F]{64}$/.test(hot.trim()) || !(Number(days) > 0 && Number(days) <= 365)} onClick={signHere}>Подписать здесь и сохранить</Btn></div>
      <Field label="…или готовый сертификат JSON" hint='{"signerKey":"…","validUntil":1767225600,"signature":"…"}'><textarea rows={2} value={paste} onChange={(e) => setPaste(e.target.value)} spellCheck={false} /></Field>
      <div className="actions"><Btn kind="ghost" disabled={!paste.trim()} onClick={() => { try { void submit(JSON.parse(paste)); } catch { toast('Неверный JSON'); } }}>Сохранить JSON</Btn></div>
    </Card>
  );
}

// ---------------------------------------------------------------- admin handover
function AdminHandover({ c, off, isAdmin, isNext, onSend, adminMsg }: { c: Chain; off: boolean; isAdmin: boolean; isNext: boolean; onSend: SendFn; adminMsg: MsgFn }) {
  const [next, setNext] = useState('');
  const to = parseAddr(next);
  return (
    <>
      <h3>Передать права</h3>
      <Field label="Новый админ" hint="Два шага: вы назначаете, новый админ принимает со своего кошелька. До этого ничего не меняется."><input value={next} onChange={(e) => setNext(e.target.value)} placeholder="UQ…" spellCheck={false} /></Field>
      <div className="actions">
        <Btn disabled={off || !isAdmin || !to} onClick={() => void onSend('Назначение админа', [adminMsg(changeMinterAdminBody(to!))], (n) => n.state.nextAdmin?.equals(to!) === true)}>Назначить</Btn>
        {isNext && <Btn disabled={off} onClick={() => void onSend('Принятие прав', [adminMsg(claimMinterAdminBody())], (n) => n.state.nextAdmin === null)}>Принять права админа</Btn>}
      </div>
      {c.state.nextAdmin && <p className="hint">Назначен {fmtAddr(c.state.nextAdmin)}: ждёт, пока он примет права.</p>}
    </>
  );
}

// ---------------------------------------------------------------- revoke: the one irreversible step
function RevokeScreen({ c, minter, signer, busy, onCancel, onConfirm }: { c: Chain; minter: Address; signer: Signer | null; busy: string; onCancel: () => void; onConfirm: () => Promise<void> }) {
  const symbol = c.state.metadata.symbol || 'TOKEN';
  const phrase = `ОТОЗВАТЬ ${symbol}`;
  const [typed, setTyped] = useState('');
  const [sure, setSure] = useState(false);
  const [wait, setWait] = useState(10);
  useEffect(() => { const t = setInterval(() => setWait((w) => Math.max(0, w - 1)), 1000); return () => clearInterval(t); }, []);
  const stuck = c.balance > toNano('0.1') ? c.balance - toNano('0.1') : 0n;
  const isAdmin = !!signer && !!c.state.admin && c.state.admin.equals(signer.address);
  const ready = isAdmin && typed.trim() === phrase && sure && wait === 0 && !busy;
  return (
    <div className="revoke">
      <h1>Отзыв прав на токен</h1>
      <Card className="danger-zone">
        <p><b>Это необратимо.</b> Админом станет нулевой адрес. Никто, включая вас и ваш новый кошелёк, не сможет вернуть права: в контракте нет такой операции.</p>
        <h3>Что замёрзнет навсегда</h3>
        <ul className="consequences">
          <li>Минт: ни одного нового токена ни одного вида, кроме клеймов игроков в пределах лимитов.</li>
          <li>Виды: останутся {c.kinds.length} зарегистрированных ({c.kinds.map((k) => k.meta.name ?? `#${k.id}`).join(', ') || 'ни одного'}). Новые завести нельзя.</li>
          <li>Лимиты выпуска: остаются как есть (они и так не меняются).</li>
          <li>Превращения: останутся <b>{c.state.convertEnabled ? 'ВКЛЮЧЁННЫМИ' : 'ВЫКЛЮЧЕННЫМИ'}</b> навсегда, рецепты тоже не изменить.</li>
          <li>Название, символ и картинка: «{c.state.metadata.name ?? '—'}» / {symbol} навсегда.</li>
          <li>TON на контракте: {units(stuck, 9, 3)} TON нельзя будет вывести.</li>
          {c.state.nextAdmin && <li>Назначенный следующий админ {fmtAddr(c.state.nextAdmin)} будет снят.</li>}
        </ul>
        <h3>Что продолжит работать</h3>
        <ul className="consequences ok-list">
          <li>Переводы, сжигание и клеймы игроков (по сертификату горячего ключа; холодный ключ и так не меняется).</li>
          <li>Панель игры: задания, награды, шансы выпадения, рассылки — это не контракт.</li>
        </ul>
        <div className="rows">
          <div><span>Сеть</span><b className={testnet ? '' : 'bad'}>{cfg.network}</b></div>
          <div><span>Контракт</span><b className="mono">{fmtAddr(minter)}</b></div>
          <div><span>Подписывает</span><b className={isAdmin ? 'ok' : 'bad'}>{signer ? fmtAddr(signer.address) : 'кошелёк не подключён'}{isAdmin ? ' (админ)' : ' (не админ)'}</b></div>
        </div>
        <label className="check"><input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} /> Я понимаю, что права нельзя вернуть и все пункты выше замёрзнут навсегда.</label>
        <Field label={`Введите «${phrase}»`}><input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={phrase} autoComplete="off" /></Field>
        <div className="actions">
          <Btn kind="ghost" onClick={onCancel} disabled={!!busy}>Отмена</Btn>
          <Btn kind="danger" disabled={!ready} onClick={() => void onConfirm()}>{busy ? 'Ждём сеть…' : wait > 0 ? `Отозвать навсегда (${wait})` : 'Отозвать навсегда'}</Btn>
        </div>
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------- choosing / creating the minter
function ChangeMinter({ ov, reload }: { ov: Overview; reload: () => Promise<void> }) {
  const toast = useToast();
  const [v, setV] = useState('');
  const a = parseAddr(v);
  const save = async (raw: string) => { try { await api.admin({ action: 'multi.set', minter: raw }); toast(raw ? 'Контракт выбран' : 'Контракт сброшен'); await reload(); } catch (e) { toast(errText(e)); } };
  return (
    <>
      <Field label="Адрес контракта SFT (minter)" hint="Панель будет управлять этим контрактом"><input value={v} onChange={(e) => setV(e.target.value)} placeholder="EQ…" spellCheck={false} /></Field>
      <div className="actions">
        <Btn disabled={!a} onClick={() => void save(a!.toRawString())}>Выбрать</Btn>
        {ov.multi.minter && <Btn kind="ghost" onClick={() => void save('')}>Сбросить (создать новый)</Btn>}
      </div>
    </>
  );
}

function SetupMinter({ signer, ov, reload }: { signer: Signer | null; ov: Overview; reload: () => Promise<void> }) {
  const toast = useToast();
  const [f, setF] = useState({ name: 'Egg', symbol: 'EGG', description: 'Hatch eggs: egg, golden, diamond, cocoon.', image: '', cold: '' });
  const [gen, setGen] = useState<{ seed: string; pub: string } | null>(null);
  const [saved, setSaved] = useState(false);
  const [stage, setStage] = useState<'form' | 'sending' | 'waiting'>('form');
  const coldOk = /^[0-9a-fA-F]{64}$/.test(f.cold.trim());
  const spec = useMemo(() => {
    if (!signer || !coldOk || !f.name || !f.symbol) return null;
    try { return multiMinterStateInit({ admin: signer.address, certKey: Buffer.from(f.cold.trim(), 'hex'), metadata: multiMetadata({ name: f.name, symbol: f.symbol, description: f.description, image: f.image }) }); } catch { return null; }
  }, [signer, coldOk, f]);
  const generate = async () => {
    const seed = await getSecureRandomBytes(32);
    const kp = keyPairFromSeed(seed);
    setGen({ seed: seed.toString('hex'), pub: kp.publicKey.toString('hex') });
    setF({ ...f, cold: kp.publicKey.toString('hex') });
    setSaved(false);
  };
  const deploy = async () => {
    if (!spec || !signer) return;
    setStage('sending');
    try {
      await signer.send([{ to: spec.address, value: MULTI_DEPLOY_VALUE, bounce: false, init: spec.init, body: multiTopUpBody() }]);
      setStage('waiting');
      for (let i = 0; i < 30; i++) {
        await sleep(4000);
        if (await ton().isContractDeployed(spec.address).catch(() => false)) {
          await api.admin({ action: 'multi.set', minter: spec.address.toRawString() });
          toast('Контракт развёрнут ✓');
          await reload();
          return;
        }
      }
      toast('Пока не видно в сети — проверьте адрес через минуту');
    } catch (e) { toast(errText(e)); }
    setStage('form');
  };
  return (
    <>
      <Card title="Создать токен SFT">
        <p className="hint">Разворачивает контракт multi-jetton с вашего подключённого кошелька: он станет админом. Виды (egg, золотое, алмазное, cocoon) регистрируются следующим шагом.</p>
        <div className="form2">
          <Field label="Название"><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={32} /></Field>
          <Field label="Символ"><input value={f.symbol} onChange={(e) => setF({ ...f, symbol: e.target.value })} maxLength={12} /></Field>
          <Field label="Описание"><input value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} maxLength={200} /></Field>
          <Field label="Картинка (https)"><input value={f.image} onChange={(e) => setF({ ...f, image: e.target.value })} /></Field>
        </div>
        <Field label="Холодный ключ (публичный, hex)" hint="Навсегда в контракте и в адресе каждого кошелька. Его seed храните офлайн."><input value={f.cold} onChange={(e) => { setF({ ...f, cold: e.target.value }); setGen(null); }} spellCheck={false} className="mono" /></Field>
        <div className="actions"><Btn kind="ghost" onClick={() => void generate()}>Сгенерировать холодный ключ</Btn></div>
        {gen && (
          <div className="warn">
            <b>Seed холодного ключа — запишите и уберите офлайн. Он больше не покажется:</b>
            <div className="mono seed">{gen.seed}</div>
            <label className="check"><input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} /> Я сохранил seed офлайн</label>
          </div>
        )}
        <div className="rows">
          <div><span>Админ</span><b className="mono">{signer ? fmtAddr(signer.address) : 'подключите кошелёк'}</b></div>
          <div><span>Адрес контракта</span><b className="mono">{spec ? fmtAddr(spec.address) : '—'}</b></div>
          <div><span>Стоимость</span><b>≈ 0.3 TON</b></div>
          <div><span>Сеть</span><b className={testnet ? '' : 'bad'}>{cfg.network}</b></div>
        </div>
        <div className="actions"><Btn disabled={!spec || stage !== 'form' || (!!gen && !saved)} onClick={() => void deploy()}>{stage === 'sending' ? 'Подтвердите в кошельке…' : stage === 'waiting' ? 'Разворачиваем…' : 'Создать токен'}</Btn></div>
      </Card>
      <Card title="Уже есть контракт"><ChangeMinter ov={ov} reload={reload} /></Card>
    </>
  );
}
