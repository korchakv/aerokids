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
export type Control = {
  rows: Row[]; balances: Record<string, number>; today: string;
  review: {lesson_id: string; name: string; starts_at: string}[];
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
      {row.invoices.map(i => <small key={i.id}>{(i.amount / 100).toLocaleString("uk-UA")} грн {i.due && " · до " + i.due}</small>)}
      {!row.invoices.length && row.due && <small>Наступне заняття · {row.due}</small>}
      {row.follow && <small>Контакт · {row.follow}</small>}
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

export function BillingControl({ data, session, refresh, open, lesson }: {
  data: Control; session: Session; refresh: () => Promise<void>; open: (id:string) => void; lesson: (id:string) => void;
}) {
  const [filter, setFilter] = useState("today");
  const filters = [
    ["today","Зв’язатися"],["waiting","Заплановані"],["debt","Борг за заняття"],["pending","Без пакета"],
  ];
  const rows = data.rows.filter(r => filter === "pending" ? r.pending > 0 : filter === "debt" ? (r.balance ?? 0) < 0 : filter === "waiting" ? r.waiting : !r.waiting);
  if (!data.rows.length && !data.review.length) return null;
  return <section className="panel contactPanel">
    <div className="panelHead"><h2>Контроль оплат</h2><button className="search" onClick={() => void refresh()}>Оновити</button></div>
    <div className="contactTabs">{filters.map(([id,label]) => <button key={id} aria-pressed={filter === id} className={filter === id ? "primary" : "search"} onClick={() => setFilter(id)}>{label}</button>)}</div>
    {rows.map(r => <ContactRow key={r.student_id+r.task+String(r.follow)} session={session} row={r} today={data.today} refresh={refresh} open={() => open(r.student_id)}/>)}
    {!rows.length && <p>У цьому списку немає завдань.</p>}
    {!!data.review.length && <details><summary>Перевірити старі відмітки без списання · {data.review.length}</summary>
      <p>Борг автоматично не нараховано. Перевірте тариф і журнал.</p>
      {data.review.map((r,i) => <button key={i} className="search" onClick={() => lesson(r.lesson_id)}>{r.name} · {new Date(r.starts_at).toLocaleDateString("uk-UA")}</button>)}
    </details>}
  </section>;
}
