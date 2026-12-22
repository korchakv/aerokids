import { useState } from "react";
import { apiPost, type Session } from "../../api";

const outcomes = {
  called: "Зателефонували", message: "Написали", promise: "Обіцяли оплатити",
  retry: "Передзвонити", missed: "Не відповіли", pause: "Планують паузу", stop: "Планують завершити навчання",
};
type Contact = { outcome: keyof typeof outcomes; created_at: string; follow_on: string };
type Row = {
  student_id: string; task: string; name: string; label: string; contact?: string; phone?: string;
  balance: number | null; due: string | null; follow: string | null; waiting: boolean; pending: number;
  invoices: {id: string; amount: number; due: string | null}[]; history: Contact[];
};
export type BillingState = {
  label: string; balance: number | null; due: string | null; visit: string | null;
  overdue: boolean; open_count: number; amount: number; waiting: boolean;
};
export type Check = {
  student_id: string; name: string; reasons: string[];
  renew_id: string | null; plan_id: string | null; payment_id: string | null;
};
export type Control = {
  states?: Record<string, BillingState>; checks?: Check[];
  rows: Row[]; balances: Record<string, number>; today: string;
  review: {reason?: string; lesson_id: string; name: string; starts_at: string}[];
};

function ContactRow({ row, today, session, refresh, open }: {
  row: Row; today: string; session: Session; refresh: () => Promise<void>; open: () => void;
}) {
  const [outcome, choose] = useState<keyof typeof outcomes>("called");
  const [date, setDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await apiPost("/billing/contact", { student_id: row.student_id, task: row.task, outcome, follow_on: date || null }, session);
      await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Не вдалося записати контакт"); }
    finally { setBusy(false); }
  }
  return <article className="contactEntry">
    <div><button className="link" onClick={open}>{row.name}</button>
      <small>{row.contact} {row.phone && <a href={"tel:" + row.phone.replace(/\s/g, "")}>{row.phone}</a>}</small></div>
    <div><b>{row.label}</b>
      {row.balance != null && <small>{row.balance < 0 ? "Борг за заняття" : "Залишок занять"} · {Math.abs(row.balance)}</small>}
      {row.pending > 0 && <small>Без пакета · {row.pending}</small>}
      {row.invoices.map(i => <small key={i.id}>{(i.amount / 100).toLocaleString("uk-UA")} грн {i.due ? " · до " + i.due.split("-").reverse().join(".") : " · без дати"}</small>)}
      {!row.invoices.length && row.due && <small>Наступне заняття · {row.due.split("-").reverse().join(".")}</small>}
      {row.follow && <small>Контакт · {row.follow.split("-").reverse().join(".")}</small>}
    </div>
    <div>{!row.waiting && <form onSubmit={submit}>
      <select aria-label="Результат контакту" value={outcome} onChange={e => {choose(e.target.value as keyof typeof outcomes); setDate("");}}>
        {Object.entries(outcomes).map(([key,label]) => <option key={key} value={key}>{label}</option>)}
      </select>
      <label>Наступний контакт <input type="date" min={today} value={date} onChange={e => setDate(e.target.value)} required={["retry","promise"].includes(outcome)}/></label>
      <small>{date ? "Нагадати у вибрану дату" : ["retry","promise"].includes(outcome) ? "Виберіть дату" :
        "Повторити через " + ({missed:1, pause:14, stop:30, called:3, message:3, retry:0, promise:0}[outcome]) + " дн."}</small>
      <button className="search" disabled={busy}>Записати контакт</button>
    </form>}
    {error && <p role="alert">{error}</p>}
    {!!row.history.length && <details><summary>Історія контактів</summary>{row.history.map(h => <small key={h.created_at}>{new Date(h.created_at).toLocaleDateString("uk-UA")} · {outcomes[h.outcome]} → {h.follow_on}</small>)}</details>}
    </div>
  </article>;
}

export function BillingControl({ data, session, refresh, open, lesson, renew }: {
  data: Control; session: Session; refresh: () => Promise<void>;
  open: (id:string, payment?:string) => void; lesson: (id:string) => void; renew: (item:Check) => void;
}) {
  const [filter, setFilter] = useState("today");
  const checks = data.checks ?? [];
  const filters: [string,string,Row[]][] = [
    ["today","Зв’язатися",data.rows.filter(r => !r.waiting)],
    ["waiting","Заплановані",data.rows.filter(r => r.waiting)],
    ["debt","Борг за заняття",data.rows.filter(r => (r.balance ?? 0)<0)],
    ["pending","Без пакета",data.rows.filter(r => r.pending>0)],
    ["review","Потребують перевірки",[]],
  ];
  const rows = filters.find(([id]) => id === filter)?.[2] ?? [];
  const count = checks.length + data.review.length;
  if (!data.rows.length && !count) return null;
  return <section className="panel contactPanel">
    <div className="panelHead"><h2>Контроль оплат</h2><button className="search" onClick={() => void refresh()}>Оновити</button></div>
    <div className="contactTabs">{filters.map(([id,label,items]) => <button key={id} aria-pressed={filter === id}
      className={filter === id ? "primary" : "search"} onClick={() => setFilter(id)}>{label} · {id==="review" ? count : items.length}</button>)}</div>
    {filter === "review" ? <>
      {count > 0 && <p>Перевірте історію перед нарахуванням. Цей список не створює боргів.</p>}
      {checks.map(c => <article className="contactEntry" key={c.student_id}>
        <button className="link" onClick={() => open(c.student_id,c.payment_id ?? undefined)}>{c.name}</button>
        <div>{c.reasons.map(reason => <small key={reason}>{reason}</small>)}</div>
        {c.renew_id && <button className="search" onClick={() => renew(c)}>Переглянути продовження</button>}
      </article>)}
      {data.review.map((r,i) => <button key={i} className="search" onClick={() => lesson(r.lesson_id)}>
        {r.name} · {new Date(r.starts_at).toLocaleDateString("uk-UA")} · {r.reason ?? "Перевірити списання"}
      </button>)}
      {!count && <p>Немає записів для перевірки.</p>}
    </> : <>
      {rows.map(r => <ContactRow key={r.student_id+r.task+String(r.follow)} session={session} row={r} today={data.today} refresh={refresh} open={() => open(r.student_id,r.invoices[0]?.id)}/>)}
      {!rows.length && <p>У цьому списку немає завдань.</p>}
    </>}
  </section>;
}
