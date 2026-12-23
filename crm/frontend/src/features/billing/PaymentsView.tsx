import { useEffect, useState } from "react";
import { UiIcon } from "../../components/UiIcon";
import { Balance, lessons, paidText, tariffTitle, type Control, type VisitEvent } from "./BillingControl";
import type { PaymentDemo, PlanDemo } from "./model";

type Props = {
  states?: Control["states"];
  query: string;
  onQueryChange: (value: string) => void;
  loadHistory: (id: string) => Promise<{events: VisitEvent[]; payments: PaymentDemo[]}>;
  plans: PlanDemo[];
  money: (value: number) => string;
  canManagePlans: boolean;
  showInactivePlans: boolean;
  onOpenPaymentForm: (student?: string, plan?: string) => void;
  onOpenPaymentAction: (payment: PaymentDemo, type: "partial" | "refund" | "adjustment") => void;
  onOpenPlanCreate: () => void;
  onOpenPlanEdit: (plan: PlanDemo) => void | Promise<void>;
  onToggleInactivePlans: () => void;
};

const kinds = { payment:"Оплачено", refund:"Повернено", adjustment_increase:"Збільшення ціни",
  adjustment_decrease:"Зменшення ціни", visit:"Списано" };

export function PaymentsView({ states, query, onQueryChange, loadHistory, plans, money,
  canManagePlans, showInactivePlans, onOpenPaymentForm, onOpenPaymentAction,
  onOpenPlanCreate, onOpenPlanEdit, onToggleInactivePlans }: Props) {
  const activePlans = plans.filter(plan => plan.isActive);
  const inactivePlans = plans.filter(plan => !plan.isActive);
  const [expanded, expand] = useState("");
  const [history, setHistory] = useState<Awaited<ReturnType<Props["loadHistory"]>>>();
  const [failed, setFailed] = useState(false);
  const [showArchive, setShowArchive] = useState(false);
  useEffect(() => {
    let cancelled = false;
    setHistory(undefined);
    setFailed(false);
    if (expanded) loadHistory(expanded).then(result => {
      if (!cancelled) setHistory(result);
    }).catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [expanded, states]);
  const rows = Object.entries(states ?? {}).filter(([,s]) => (s.active || showArchive)
    && s.name.toLowerCase().includes(query.trim().toLowerCase()))
    .sort(([,a],[,b]) => a.balance - b.balance || a.name.localeCompare(b.name, "uk"));
  return <section className="paymentsLayout" data-testid="payments-workspace">
    <div className="paymentsMain">
      <article className="panel paymentsPanel">
        <div className="panelHead"><h2>Оплати учнів</h2>
          <button className="primary" onClick={() => onOpenPaymentForm()}><UiIcon name="plus" size={16}/> Нова оплата</button>
        </div>
        <input className="visitSearch" type="search" data-testid="payments-search" aria-label="Пошук учня"
          value={query} placeholder="Пошук учня" onChange={e => onQueryChange(e.target.value)} />
        {Object.values(states ?? {}).some(s => !s.active) &&
          <label><input type="checkbox" checked={showArchive} onChange={e => setShowArchive(e.target.checked)}/> Включити неактивних</label>}
        <div className="visitList">
          <div className="visitLine visitHead"><span>Учень</span><span>Остання оплата</span><span>Доступно</span><span /></div>
          {!states ? <div className="emptyState">Дані про оплати недоступні</div> :
            !rows.length && <div className="emptyState">За цим фільтром оплат не знайдено.</div>}
          {rows.map(([id, student]) => <div key={id}>
            <div className="visitLine">
              <button className="visitName" aria-expanded={expanded === id} title="Історія оплат і списань"
                onClick={() => { setHistory(undefined); expand(expanded === id ? "" : id); }}>
                <UiIcon name="forward" size={14}/>{student.name}{!student.active && " · Неактивний"}
              </button>
              <span className="visitPaid">{paidText(student.last, money)}</span>
              <Balance value={student.balance}/>
              {student.active && <button className="primary" onClick={() => onOpenPaymentForm(id, student.last?.plan_id ?? undefined)}>Поповнити</button>}
            </div>
            {expanded === id && <section className="visitHistory">
              <b>Історія оплат і списань</b>
              {failed ? <p role="alert">Не вдалося відкрити історію.</p> : !history ? <p>Завантаження…</p> :
                !history.events.length ? <p>Операцій ще немає.</p> : history.events.map((e,i) => {
                  const p = history.payments.find(p => p.id === e.payment);
                  const actions = p && p.status !== "cancelled" && p.status !== "refunded" &&
                    history.events.findIndex(row => row.payment === p.id) === i;
                  return <div key={i}>
                    <time>{new Date(e.at).toLocaleDateString("uk-UA", {timeZone:"Europe/Kyiv"})}</time>
                    <span>{kinds[e.kind]} · {e.units ? lessons(e.units) : money((e.amount ?? 0)/100)}
                      {e.source === "absent" && " · Історичне списання за пропуск"}</span>
                    {actions && p && <>
                      {p.balanceAmount > 0 && <button className="link" onClick={() => onOpenPaymentAction(p,"partial")}>Доплатити</button>}
                      {p.paidAmount > p.refundedAmount && <button className="link" onClick={() => onOpenPaymentAction(p,"refund")}>Повернути кошти</button>}
                      <button className="link" onClick={() => onOpenPaymentAction(p,"adjustment")}>Змінити суму</button>
                    </>}
                  </div>;
                })}
            </section>}
          </div>)}
        </div>
      </article>
    </div>
    <aside className="paymentsSide">
      <article className="panel tariffPanel">
        <div className="panelHead"><div><h2>Тарифи</h2></div><div className="miniActions"><span className="counter">{activePlans.length}</span>{canManagePlans && <button className="link" onClick={onOpenPlanCreate}><UiIcon name="plus" size={16} /> Новий тариф</button>}</div></div>
        <div className="planCards">
          {activePlans.map((plan) => <div className="planCard tariffCard" key={plan.id}>
            <div><b>{tariffTitle(plan.name)}</b><span>{plan.lessons && !tariffTitle(plan.name).includes("занят") ? lessons(plan.lessons) : ""}</span></div>
            <div className="tariffCardRight"><strong>{plan.price ? money(plan.price) : "Індивідуально"}</strong>{canManagePlans && <button className="tariffEditButton" type="button" title="Редагувати тариф" aria-label={"Редагувати " + plan.name} onClick={() => void onOpenPlanEdit(plan)}><UiIcon name="edit" size={13} /></button>}</div>
          </div>)}
          {activePlans.length === 0 && <div className="emptyState compactEmpty">Активних тарифів немає.</div>}
        </div>
        {inactivePlans.length > 0 && <div className="inactiveTariffs">
          <button className="inactiveTariffsToggle" type="button" onClick={onToggleInactivePlans}><span>Неактивні</span><small>{inactivePlans.length}</small><i>{showInactivePlans ? "↑" : "↓"}</i></button>
          {showInactivePlans && <div className="planCards inactivePlanCards">{inactivePlans.map((plan) => <div className="planCard tariffCard inactive" key={plan.id}>
            <div><b>{tariffTitle(plan.name)}<em>Неактивний</em></b><span>{plan.lessons && !tariffTitle(plan.name).includes("занят") ? lessons(plan.lessons) : ""}</span></div>
            <div className="tariffCardRight"><strong>{plan.price ? money(plan.price) : "Індивідуально"}</strong>{canManagePlans && <button className="tariffEditButton" type="button" title="Редагувати тариф" aria-label={"Редагувати " + plan.name} onClick={() => void onOpenPlanEdit(plan)}><UiIcon name="edit" size={13} /></button>}</div>
          </div>)}</div>}
        </div>}
      </article>
    </aside>
  </section>;
}
