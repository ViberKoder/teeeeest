// The owner's sections for the game itself: kinds of eggs and their drop chances, tasks, squads, broadcasts and statistics.
// Everything goes through the bot's admin endpoint, which lets only the root admins (the owner) in.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api/server';
import { useToast } from '../ui/toast';
import type { Overview } from './data';
import { ago, Bar, Btn, Card, errText, Field, sleep, Stat, units } from './kit';

function useAdmin<T>(input: Record<string, unknown>, deps: unknown[] = []) {
  const toast = useToast();
  const [data, setData] = useState<T | null>(null);
  const load = useCallback(async () => {
    try { setData(await api.admin<T>(input)); } catch (e) { toast(errText(e)); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => { void load(); }, [load]);
  return [data, load, setData] as const;
}
const call = async (toast: (m: string) => void, input: Record<string, unknown>, ok?: string) => {
  try { const r = await api.admin(input); if (ok) toast(ok); return r; } catch (e) { toast(errText(e)); return null; }
};

// ---------------------------------------------------------------- eggs
interface Kind { id: number; slug: string; name: string; emoji: string; customEmojiId: string; weight: number; amount: string; enabled: number; sort: number }
export function EggsTab() {
  const toast = useToast();
  const [data, , setData] = useAdmin<{ kinds: Kind[]; chances: Record<number, number> }>({ action: 'kinds.get' });
  const [rows, setRows] = useState<Kind[] | null>(null);
  useEffect(() => { if (data) setRows(data.kinds.map((k) => ({ ...k }))); }, [data]);
  const [preview, setPreview] = useState<Record<string, boolean>>({});
  const live = useMemo(() => {
    if (!rows) return {};
    const on = rows.filter((k) => k.enabled && Number(k.weight) > 0);
    const sum = on.reduce((s, k) => s + Number(k.weight), 0);
    return Object.fromEntries(rows.map((k) => [k.id, k.enabled && sum ? (Number(k.weight) / sum) * 100 : 0]));
  }, [rows]);
  if (!rows) return <><h1>Яйца</h1><Card><p>Загрузка…</p></Card></>;
  const set = (i: number, patch: Partial<Kind>) => setRows(rows.map((k, j) => (j === i ? { ...k, ...patch } : k)));
  const save = async () => {
    const r = await call(toast, { action: 'kinds.save', kinds: rows }, 'Сохранено: бот использует сразу') as { kinds: Kind[]; chances: Record<number, number> } | null;
    if (r) setData(r);
  };
  const check = async () => {
    const ids = rows.map((k) => k.customEmojiId).filter(Boolean);
    const r = await call(toast, { action: 'emoji.lookup', ids }) as { stickers: { id: string; animated: boolean }[] } | null;
    if (r) { setPreview(Object.fromEntries(ids.map((id) => [id, r.stickers.some((s) => s.id === id)]))); toast(`Найдено ${r.stickers.length} из ${ids.length}`); }
  };
  const add = () => setRows([...rows, { id: Math.max(4, ...rows.map((k) => k.id)) + 1, slug: '', name: '', emoji: '🥚', customEmojiId: '', weight: 0, amount: '1', enabled: 1, sort: rows.length + 1 }]);
  return (
    <>
      <h1>Яйца</h1>
      <Card title="Виды и шанс выпадения">
        <table className="kinds"><thead><tr><th>ID</th><th>Вид</th><th>Эмодзи</th><th>ID анимированного эмодзи</th><th>Вес</th><th>Шанс</th><th>За выпадение</th><th>Вкл</th></tr></thead><tbody>
          {rows.map((k, i) => (
            <tr key={i} className={k.enabled ? '' : 'off'}>
              <td><input className="mini" value={k.id} onChange={(e) => set(i, { id: Number(e.target.value) || 0 })} inputMode="numeric" /></td>
              <td><input value={k.name} onChange={(e) => set(i, { name: e.target.value })} placeholder="Название" /><input className="mini mono" value={k.slug} onChange={(e) => set(i, { slug: e.target.value })} placeholder="slug" /></td>
              <td><input className="mini" value={k.emoji} onChange={(e) => set(i, { emoji: e.target.value })} /></td>
              <td><input className="mono" value={k.customEmojiId} onChange={(e) => set(i, { customEmojiId: e.target.value.trim() })} placeholder="5368…" />{k.customEmojiId && preview[k.customEmojiId] !== undefined && <span className={preview[k.customEmojiId] ? 'ok' : 'bad'}>{preview[k.customEmojiId] ? ' ✓' : ' не найден'}</span>}</td>
              <td><input className="mini" value={k.weight} onChange={(e) => set(i, { weight: Number(e.target.value.replace(/\D/g, '')) || 0 })} inputMode="numeric" /></td>
              <td><b>{(live[k.id] ?? 0).toFixed(2)}%</b></td>
              <td><input className="mini" value={k.amount} onChange={(e) => set(i, { amount: e.target.value })} inputMode="decimal" /></td>
              <td><input type="checkbox" checked={!!k.enabled} onChange={(e) => set(i, { enabled: e.target.checked ? 1 : 0 })} /></td>
            </tr>
          ))}
        </tbody></table>
        <div className="actions sticky">
          <Btn onClick={() => void save()}>Сохранить</Btn>
          <Btn kind="ghost" onClick={add}>Добавить вид</Btn>
          <Btn kind="ghost" onClick={() => void check()}>Проверить эмодзи</Btn>
          <Btn kind="ghost" onClick={() => data && setRows(data.kinds.map((k) => ({ ...k })))}>Сбросить</Btn>
        </div>
        <p className="hint">Шанс = вес вида / сумма весов включённых видов. Каждое выпадение выбирает вид случайно (криптографический random на сервере). ID вида совпадает с ID в контракте SFT: так выпавшее яйцо клеймится тем же видом.</p>
        <p className="hint">Как узнать ID анимированного эмодзи: отправьте его боту в личку (вы админ) — бот ответит его ID. Бот может отправлять такие эмодзи в сообщениях и в инлайн-режиме.</p>
      </Card>
    </>
  );
}

// ---------------------------------------------------------------- tasks
interface Builtin { id: string; title: string; hint: string; chain: boolean; setting: string; reward: string; done: number }
interface Custom { id: number; type: 'link' | 'channel' | 'code'; title: string; hint: string; url: string; chat: string; code: string; reward: string; active: number; sort: number; done: number }
const TYPE_RU = { link: 'Открыть ссылку', channel: 'Подписаться на канал', code: 'Ввести код' } as const;
const empty = { id: 0, type: 'channel' as Custom['type'], title: '', hint: '', url: '', chat: '', code: '', reward: '1', sort: 0 };

export function TasksTab({ ov, reload }: { ov: Overview; reload: () => Promise<void> }) {
  const toast = useToast();
  const [data, load] = useAdmin<{ builtin: Builtin[]; custom: Custom[] }>({ action: 'tasks.get' });
  const [f, setF] = useState(empty);
  const [rewards, setRewards] = useState<Record<string, string>>({});
  useEffect(() => { setRewards(Object.fromEntries(Object.keys(ov.settings.spec).filter((k) => k.startsWith('reward_task_')).map((k) => [k, ov.settings.values[k]]))); }, [ov.settings]);
  const edit = (t: Custom) => setF({ id: t.id, type: t.type, title: t.title, hint: t.hint, url: t.url, chat: t.chat, code: t.code, reward: units(t.reward, 9, 9).replace(/\s/g, '').replace(/\.?0+$/, ''), sort: t.sort });
  const save = async () => { if (await call(toast, { action: 'task.save', task: f.id ? f : { ...f, id: undefined } }, f.id ? 'Задание обновлено' : 'Задание добавлено')) { setF(empty); await load(); } };
  const saveRewards = async () => {
    const changed = Object.fromEntries(Object.entries(rewards).filter(([k, v]) => v !== ov.settings.values[k]));
    if (await call(toast, { action: 'settings.set', values: changed }, 'Награды сохранены')) { await reload(); await load(); }
  };
  if (!data) return <><h1>Задания</h1><Card><p>Загрузка…</p></Card></>;
  return (
    <>
      <h1>Задания</h1>
      <Card title="Свои задания">
        <table><thead><tr><th>Задание</th><th>Тип</th><th>Награда</th><th>Выполнили</th><th /></tr></thead><tbody>
          {data.custom.map((t) => (
            <tr key={t.id} className={t.active ? '' : 'off'}>
              <td><b>{t.title}</b>{t.hint && <div className="muted">{t.hint}</div>}<div className="muted mono">{t.type === 'channel' ? t.chat : t.type === 'code' ? `код: ${t.code}` : t.url}</div></td>
              <td>{TYPE_RU[t.type]}</td><td>{units(t.reward, 9, 2)} EGG</td><td>{t.done}</td>
              <td className="r nowrap">
                <Btn kind="ghost" onClick={() => edit(t)}>Изменить</Btn>{' '}
                <Btn kind="ghost" onClick={() => void call(toast, { action: 'task.toggle', id: t.id, active: !t.active }).then(load)}>{t.active ? 'Выключить' : 'Включить'}</Btn>{' '}
                <Btn kind="ghost" onClick={() => { if (confirmDelete(t.title)) void call(toast, { action: 'task.delete', id: t.id }, 'Удалено').then(load); }}>Удалить</Btn>
              </td>
            </tr>
          ))}
          {data.custom.length === 0 && <tr><td colSpan={5} className="muted">Своих заданий пока нет.</td></tr>}
        </tbody></table>
      </Card>
      <Card title={f.id ? `Изменить задание #${f.id}` : 'Новое задание'}>
        <div className="form2">
          <Field label="Тип"><select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as Custom['type'] })}>{Object.entries(TYPE_RU).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
          <Field label="Награда, EGG"><input value={f.reward} onChange={(e) => setF({ ...f, reward: e.target.value })} inputMode="decimal" /></Field>
          <Field label="Название"><input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} maxLength={64} /></Field>
          <Field label="Подсказка"><input value={f.hint} onChange={(e) => setF({ ...f, hint: e.target.value })} maxLength={140} /></Field>
          {f.type === 'channel' && <Field label="Канал" hint="@username или -100…; бот должен быть там админом — он проверяет подписку"><input value={f.chat} onChange={(e) => setF({ ...f, chat: e.target.value })} placeholder="@eggnews" /></Field>}
          {f.type === 'code' && <Field label="Секретный код" hint="регистр и пробелы не важны"><input value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} /></Field>}
          <Field label="Ссылка" hint={f.type === 'link' ? 'обязательно' : 'необязательно'}><input value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} placeholder="https://" /></Field>
          <Field label="Порядок"><input value={f.sort} onChange={(e) => setF({ ...f, sort: Number(e.target.value) || 0 })} inputMode="numeric" /></Field>
        </div>
        <div className="actions"><Btn onClick={() => void save()} disabled={!f.title}>{f.id ? 'Сохранить' : 'Добавить'}</Btn>{f.id ? <Btn kind="ghost" onClick={() => setF(empty)}>Отмена</Btn> : null}</div>
        <p className="hint">Подписка проверяется у Telegram. «Открыть ссылку» Telegram проверить не может — оно платит по нажатию, держите награду маленькой. Все задания платят один раз и только тем, кто уже сыграл хотя бы раз (защита от ферм аккаунтов).</p>
      </Card>
      <Card title="Встроенные задания">
        <table><thead><tr><th>Задание</th><th>Награда, EGG</th><th>Выполнили</th></tr></thead><tbody>
          {data.builtin.map((t) => (
            <tr key={t.id}><td><b>{t.title}</b><div className="muted">{t.hint}{t.chain ? ' · проверка в блокчейне' : ''}</div></td>
              <td><input className={`mini ${rewards[t.setting] !== ov.settings.values[t.setting] ? 'dirty' : ''}`} value={rewards[t.setting] ?? ''} onChange={(e) => setRewards({ ...rewards, [t.setting]: e.target.value })} inputMode="decimal" /></td><td>{t.done}</td></tr>
          ))}
        </tbody></table>
        <div className="actions"><Btn onClick={() => void saveRewards()} disabled={Object.entries(rewards).every(([k, v]) => v === ov.settings.values[k])}>Сохранить награды</Btn></div>
      </Card>
    </>
  );
}
const confirmDelete = (title: string) => window.confirm(`Удалить задание «${title}»? Уже выданные награды останутся у игроков.`);

// ---------------------------------------------------------------- squads
interface SquadRow { id: number; name: string; link: string | null; members: number; score?: string; rank?: number; owner?: number }
export function SquadsTab({ ov }: { ov: Overview }) {
  const toast = useToast();
  const [q, setQ] = useState('');
  const [data, load] = useAdmin<{ week: number; total: number; inSquads: number; board: SquadRow[]; last: SquadRow[]; found: SquadRow[] }>({ action: 'squads.get', q }, [q]);
  const [edit, setEdit] = useState<SquadRow | null>(null);
  const prizes = ['squad_prize_1', 'squad_prize_2', 'squad_prize_3'].map((k) => ov.settings.values[k]);
  return (
    <>
      <h1>Сквады</h1>
      {data && (
        <div className="stats">
          <Stat k="Сквадов" v={data.total} />
          <Stat k="Игроков в сквадах" v={data.inSquads} />
          <Stat k="Призы недели" v={`${prizes.join(' / ')}`} sub="EGG каждому игравшему, меняются во вкладке Игра" />
        </div>
      )}
      <Card>
        <form className="searchrow" onSubmit={(e) => { e.preventDefault(); void load(); }}>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Поиск по имени или ID" />
        </form>
        {data?.found.length ? <SquadTable rows={data.found} onEdit={setEdit} /> : q ? <p className="muted">Ничего не найдено.</p> : null}
      </Card>
      {edit && <SquadEdit s={edit} onDone={async () => { setEdit(null); await load(); }} toast={toast} />}
      {data && <Card title="Топ недели"><SquadTable rows={data.board} onEdit={setEdit} score /></Card>}
      {data && data.last.length > 0 && <Card title="Победители прошлой недели"><SquadTable rows={data.last} onEdit={setEdit} score /></Card>}
    </>
  );
}
function SquadTable({ rows, onEdit, score }: { rows: SquadRow[]; onEdit: (s: SquadRow) => void; score?: boolean }) {
  return (
    <table><thead><tr>{score && <th>#</th>}<th>Сквад</th><th>Участников</th>{score && <th>Очки, EGG</th>}<th /></tr></thead><tbody>
      {rows.map((s) => (
        <tr key={s.id}>{score && <td>{s.rank}</td>}<td><b>{s.name}</b> <span className="muted">#{s.id}</span>{s.link && <div><a className="lnk" href={s.link} target="_blank" rel="noreferrer">{s.link}</a></div>}</td>
          <td>{s.members}</td>{score && <td>{units(s.score ?? '0', 9, 0)}</td>}<td className="r"><Btn kind="ghost" onClick={() => onEdit(s)}>Изменить</Btn></td></tr>
      ))}
    </tbody></table>
  );
}
function SquadEdit({ s, onDone, toast }: { s: SquadRow; onDone: () => Promise<void>; toast: (m: string) => void }) {
  const [name, setName] = useState(s.name);
  const [link, setLink] = useState(s.link ?? '');
  const [del, setDel] = useState('');
  return (
    <Card title={`Сквад #${s.id}`}>
      <div className="form2">
        <Field label="Имя"><input value={name} onChange={(e) => setName(e.target.value)} maxLength={24} /></Field>
        <Field label="Ссылка на чат" hint="https://t.me/…"><input value={link} onChange={(e) => setLink(e.target.value)} /></Field>
      </div>
      <div className="actions"><Btn onClick={() => void call(toast, { action: 'squad.edit', id: s.id, name, link }, 'Сохранено').then((r) => r && onDone())}>Сохранить</Btn><Btn kind="ghost" onClick={() => void onDone()}>Закрыть</Btn></div>
      <hr />
      <Field label="Удалить сквад" hint={`Все ${s.members} участников выйдут из сквада. Заработанное остаётся у них. Введите имя сквада.`}><input value={del} onChange={(e) => setDel(e.target.value)} placeholder={s.name} /></Field>
      <div className="actions"><Btn kind="danger" disabled={del !== s.name} onClick={() => void call(toast, { action: 'squad.delete', id: s.id }, 'Сквад удалён').then((r) => r && onDone())}>Удалить</Btn></div>
    </Card>
  );
}

// ---------------------------------------------------------------- broadcasts
interface Bc { id: number; text: string; buttonText: string; buttonUrl: string; audience: string; status: string; sent: number; failed: number; total: number; createdAt: number; finishedAt: number }
export function BroadcastTab() {
  const toast = useToast();
  const [data, load] = useAdmin<{ audiences: Record<string, string>; sizes: Record<string, number>; list: Bc[] }>({ action: 'broadcast.list' });
  const [f, setF] = useState({ text: '', buttonText: '', buttonUrl: '', audience: 'all' });
  const [running, setRunning] = useState<number | null>(null);
  const stop = useRef(false);
  const AUD_RU: Record<string, string> = { all: 'Все игроки', wallet: 'С привязанным кошельком', squad: 'В сквадах', premium: 'Telegram Premium' };

  const drive = async (id: number) => {
    setRunning(id); stop.current = false;
    try {
      for (;;) {
        if (stop.current) break;
        const r = await api.admin<Bc>({ action: 'broadcast.step', id });
        await load();
        if (r.status === 'done' || r.status === 'paused') break;
        await sleep(1100); // ~25 messages a second, under Telegram's limit
      }
    } catch (e) { toast(errText(e)); }
    setRunning(null);
  };
  const create = async () => {
    if (!window.confirm(`Отправить сообщение: ${AUD_RU[f.audience]} (${data?.sizes[f.audience] ?? 0})?`)) return;
    const r = await call(toast, { action: 'broadcast.create', ...f }) as Bc | null;
    if (r) { setF({ ...f, text: '' }); await load(); void drive(r.id); }
  };
  return (
    <>
      <h1>Рассылка</h1>
      <Card title="Новое сообщение">
        <Field label="Текст" hint="HTML Telegram: <b>, <i>, <a href>, <tg-emoji emoji-id=…>. До 4000 символов."><textarea rows={5} value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} maxLength={4000} /></Field>
        <div className="form2">
          <Field label="Кнопка: текст" hint="необязательно"><input value={f.buttonText} onChange={(e) => setF({ ...f, buttonText: e.target.value })} maxLength={40} /></Field>
          <Field label="Кнопка: ссылка"><input value={f.buttonUrl} onChange={(e) => setF({ ...f, buttonUrl: e.target.value })} placeholder="https://t.me/hatchapp/app" /></Field>
          <Field label="Кому"><select value={f.audience} onChange={(e) => setF({ ...f, audience: e.target.value })}>{Object.keys(data?.audiences ?? AUD_RU).map((a) => <option key={a} value={a}>{AUD_RU[a] ?? a} · {data?.sizes[a] ?? '…'}</option>)}</select></Field>
        </div>
        <div className="actions">
          <Btn kind="ghost" disabled={!f.text.trim()} onClick={() => void call(toast, { action: 'broadcast.test', ...f }, 'Отправлено вам в личку')}>Тест себе</Btn>
          <Btn disabled={!f.text.trim() || running !== null} onClick={() => void create()}>Отправить</Btn>
        </div>
        <p className="hint">Рассылка идёт шагами по 25 сообщений, пока панель открыта; закрыли — нажмите «Продолжить», никто не получит сообщение дважды. Заблокировавшие бота считаются как «ошибки».</p>
      </Card>
      <Card title="История">
        <table><thead><tr><th>#</th><th>Текст</th><th>Кому</th><th>Прогресс</th><th>Статус</th><th /></tr></thead><tbody>
          {(data?.list ?? []).map((b) => (
            <tr key={b.id}>
              <td>{b.id}</td><td className="clip">{b.text}</td><td>{AUD_RU[b.audience] ?? b.audience}</td>
              <td><Bar value={BigInt(b.sent + b.failed)} max={BigInt(Math.max(1, b.total))} /><span className="muted">{b.sent} отправлено · {b.failed} ошибок · из {b.total}</span></td>
              <td>{b.status === 'done' ? `готово ${ago(b.finishedAt)}` : b.status === 'paused' ? 'пауза' : running === b.id ? 'идёт…' : 'остановлена'}</td>
              <td className="r nowrap">
                {b.status !== 'done' && running !== b.id && <Btn kind="ghost" onClick={() => void (b.status === 'paused' ? call(toast, { action: 'broadcast.pause', id: b.id, paused: false }) : Promise.resolve()).then(() => drive(b.id))}>Продолжить</Btn>}
                {running === b.id && <Btn kind="ghost" onClick={() => { stop.current = true; void call(toast, { action: 'broadcast.pause', id: b.id, paused: true }).then(load); }}>Пауза</Btn>}
              </td>
            </tr>
          ))}
          {data && data.list.length === 0 && <tr><td colSpan={6} className="muted">Рассылок ещё не было.</td></tr>}
        </tbody></table>
      </Card>
    </>
  );
}

// ---------------------------------------------------------------- statistics
interface Full {
  users: number; wallets: number; premium: number; banned: number; invited: number; dau: number; wau: number; mau: number; today: number;
  issued: string; cap: string; byKind: { kind: string; n: number; sum: string }[];
  daily: { egg: { d: number; egg: string; n: number }[]; users: { d: number; n: number }[] };
  langs: [string, number][]; top: { rank: number; name: string; score: string }[];
}
const KIND_RU: Record<string, string> = { post: 'Яйцо под постом', inline: 'Яйцо от друга', sender: 'Отправителю яйца', chsender: 'Яйцо в канал', forward: 'Репост', task: 'Задания', squadprize: 'Призы сквадов', ref: 'Рефералы', legacy: 'Старое' };
export function StatsTab() {
  const [s, load] = useAdmin<Full>({ action: 'stats.full' });
  if (!s) return <><h1>Статистика</h1><Card><p>Загрузка…</p></Card></>;
  const days = 30;
  const today = Math.floor(Date.now() / 86400000) * 86400;
  const series = Array.from({ length: days }, (_, i) => today - (days - 1 - i) * 86400);
  const u = new Map(s.daily.users.map((r) => [r.d, r.n]));
  const e = new Map(s.daily.egg.map((r) => [r.d, Number(BigInt(r.egg) / 1_000_000_000n)]));
  return (
    <>
      <h1>Статистика</h1>
      <div className="stats">
        <Stat k="Игроков" v={s.users} sub={`${s.wallets} с кошельком · ${s.premium} Premium`} />
        <Stat k="Активны за сутки" v={s.dau} sub={`сегодня ${s.today}`} />
        <Stat k="За 7 дней" v={s.wau} />
        <Stat k="За 30 дней" v={s.mau} />
        <Stat k="Пришли по приглашению" v={s.invited} />
        <Stat k="Заблокировано" v={s.banned} />
      </div>
      <Card title="Выпуск EGG против лимита в 1 млрд" right={<Btn kind="ghost" onClick={() => void load()}>Обновить</Btn>}>
        <Bar value={BigInt(s.issued)} max={BigInt(s.cap)} />
        <p className="hint">{units(s.issued, 9, 0)} из {units(s.cap, 9, 0)} EGG обещано игрокам.</p>
      </Card>
      <div className="grid2">
        <Card title="Новые игроки по дням"><Spark values={series.map((d) => u.get(d) ?? 0)} /></Card>
        <Card title="EGG выдано по дням"><Spark values={series.map((d) => e.get(d) ?? 0)} /></Card>
      </div>
      <div className="grid2">
        <Card title="Откуда EGG">
          <table><thead><tr><th>Источник</th><th>Событий</th><th>EGG</th></tr></thead><tbody>
            {s.byKind.map((r) => <tr key={r.kind}><td>{KIND_RU[r.kind] ?? r.kind}</td><td>{r.n}</td><td>{units(r.sum, 9, 0)}</td></tr>)}
          </tbody></table>
        </Card>
        <Card title="Топ игроков">
          <table><tbody>{s.top.map((p) => <tr key={p.rank}><td>{p.rank}</td><td>{p.name}</td><td className="r">{units(p.score, 9, 0)}</td></tr>)}</tbody></table>
        </Card>
      </div>
      <Card title="Языки">
        <div className="chips">{s.langs.map(([l, n]) => <span key={l}>{l} · {n}</span>)}</div>
      </Card>
    </>
  );
}
function Spark({ values }: { values: number[] }) {
  const max = Math.max(1, ...values);
  return (
    <div className="spark" role="img" aria-label="график по дням">
      {values.map((v, i) => <i key={i} style={{ height: `${Math.max(2, (v / max) * 100)}%` }} title={String(v)} />)}
      <span className="sparkmax">макс. {max}</span>
    </div>
  );
}
