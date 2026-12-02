// Small building blocks shared by the panel's sections.
import { ApiError } from '../api/server';
import { formatUnits } from '../lib/format';
import { NeedTonError } from '../provider/tg';

export function Card({ title, children, right, className }: { title?: string; children: React.ReactNode; right?: React.ReactNode; className?: string }) {
  return (
    <section className={`card ${className ?? ''}`}>
      {title && <header><h3>{title}</h3>{right}</header>}
      {children}
    </section>
  );
}
export const Field = ({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) => (
  <label className="field"><span>{label}</span>{children}{hint && <em>{hint}</em>}</label>
);
export const Stat = ({ k, v, sub }: { k: string; v: React.ReactNode; sub?: string }) => (
  <div className="stat"><span>{k}</span><b>{v}</b>{sub && <em>{sub}</em>}</div>
);
export const Btn = ({ children, onClick, kind, disabled, type }: { children: React.ReactNode; onClick?: () => void; kind?: 'danger' | 'ghost'; disabled?: boolean; type?: 'submit' | 'button' }) => (
  <button type={type ?? 'button'} className={`abtn ${kind ?? ''}`} onClick={onClick} disabled={disabled}>{children}</button>
);
export const Bar = ({ value, max }: { value: bigint; max: bigint }) => {
  const pct = max > 0n ? Number((value * 10000n) / max) / 100 : 0;
  return <div className="bar" title={`${pct.toFixed(2)}%`}><i style={{ width: `${Math.min(100, pct)}%` }} /></div>;
};

const ERRORS: Record<string, string> = {
  forbidden: 'Нет доступа', 'root-only': 'Только для владельца', 'bad-address': 'Неверный адрес', 'no-minter': 'Сначала укажите контракт токена',
  'bad-cert': 'Неверный сертификат', 'cert-expired': 'Срок сертификата уже прошёл', 'bad-signature': 'Подпись не сходится с холодным ключом контракта',
  'bad-name': 'Имя: 3–24 буквы/цифры', 'bad-link': 'Ссылка: https://t.me/…', 'name-taken': 'Имя занято', 'no-broadcast': 'Рассылка не найдена',
};
export const errText = (e: unknown) =>
  e instanceof ApiError ? ERRORS[e.code] ?? e.code.replace(/-/g, ' ') : e instanceof NeedTonError ? 'В кошельке не хватает TON на комиссию' : e instanceof Error ? e.message : 'ошибка';

export const units = (v: bigint | string, d = 9, f = 2) => formatUnits(BigInt(v), d, f);
export const ago = (t: number) => {
  const s = Math.max(0, Math.floor(Date.now() / 1000) - t);
  return s < 60 ? `${s} с назад` : s < 3600 ? `${Math.floor(s / 60)} мин назад` : s < 86400 ? `${Math.floor(s / 3600)} ч назад` : `${Math.floor(s / 86400)} дн назад`;
};
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
