import { useState } from "react";
import { UiIcon } from "../../components/UiIcon";
import type { ApiPaymentReminder, ApiStudentSubscription, WorkspaceStudent } from "../../api";
import type { EntityId, Lead } from "../leads/model";
import type { PaymentDemo, PlanDemo } from "./model";

type PaymentTotals = {
  paid: number;
  pending: number;
  overdue: number;
};

type PaymentCounts = { paid: number; pending: number; overdue: number };
type PaymentStatusFilter = "all" | "pending" | "paid" | "refunded" | "cancelled";
type PaymentOverdueFilter = "all" | "yes" | "no";

type PaymentsViewProps = {
  payments: PaymentDemo[];
  onLoadPaymentArchive: (studentId: string) => Promise<PaymentDemo[]>;
  plans: PlanDemo[];
  subscriptions: ApiStudentSubscription[];
  studentBilling: Record<string, WorkspaceStudent["billing"]>;
  leads: Lead[];
  paymentTotals: PaymentTotals;
  paymentCounts: PaymentCounts;
  query: string;
  statusFilter: PaymentStatusFilter;
  overdueFilter: PaymentOverdueFilter;
  sort: "newest" | "due" | "student";
  pageTotal: number;
  pageLimit: number;
  pageOffset: number;
  loading: boolean;
  error: string;
  onQueryChange: (value: string) => void;
  onStatusFilterChange: (value: PaymentStatusFilter) => void;
  onOverdueFilterChange: (value: PaymentOverdueFilter) => void;
  onSortChange: (value: "newest" | "due" | "student") => void;
  onPreviousPage: () => void;
  onNextPage: () => void;
  focusedPaymentId: EntityId | null;
  canManagePlans: boolean;
  showInactivePlans: boolean;
  money: (value: number) => string;
  formatPhone: (value: string) => string;
  onOpenPaymentForm: () => void;
  onOpenPaymentAction: (payment: PaymentDemo, type: "partial" | "refund" | "adjustment") => void;
  onToggleAutoRenew: (subscriptionId: EntityId, next: boolean) => void;
  onOpenPlanChange: (subscriptionId: EntityId) => void;
  onResumeSubscription: (subscriptionId: EntityId) => void;
  onPauseSubscription: (subscriptionId: EntityId) => void;
  onOpenPlanCreate: () => void;
  onOpenPlanEdit: (plan: PlanDemo) => void | Promise<void>;
  onToggleInactivePlans: () => void;
};

export function PaymentsView({
  payments,
  onLoadPaymentArchive,
  plans,
  subscriptions,
  studentBilling,
  leads,
  paymentTotals,
  paymentCounts,
  query,
  statusFilter,
  overdueFilter,
  sort,
  pageTotal,
  pageLimit,
  pageOffset,
  loading,
  error,
  onQueryChange,
  onStatusFilterChange,
  onOverdueFilterChange,
  onSortChange,
  onPreviousPage,
  onNextPage,
  focusedPaymentId,
  canManagePlans,
  showInactivePlans,
  money,
  formatPhone,
  onOpenPaymentForm,
  onOpenPaymentAction,
  onToggleAutoRenew,
  onOpenPlanChange,
  onResumeSubscription,
  onPauseSubscription,
  onOpenPlanCreate,
  onOpenPlanEdit,
  onToggleInactivePlans,
}: PaymentsViewProps) {
  const activePlans = plans.filter((plan) => plan.isActive);
  const inactivePlans = plans.filter((plan) => !plan.isActive);
  const [expandedArchiveIds, setExpandedArchiveIds] = useState<string[]>([]);
  const [archiveCache, setArchiveCache] = useState<Record<string, PaymentDemo[]>>({});
  const [archiveLoadingIds, setArchiveLoadingIds] = useState<string[]>([]);
  const [archiveErrors, setArchiveErrors] = useState<Record<string, string>>({});
  const togglePaymentArchive = async (studentId: string) => {
    const isExpanded = expandedArchiveIds.includes(studentId);
    if (isExpanded) {
      setExpandedArchiveIds((current) => current.filter((id) => id !== studentId));
      return;
    }
    setExpandedArchiveIds((current) => [...current, studentId]);
    if (archiveCache[studentId] || archiveLoadingIds.includes(studentId)) return;
    setArchiveLoadingIds((current) => [...current, studentId]);
    setArchiveErrors((current) => ({ ...current, [studentId]: "" }));
    try {
      const history = await onLoadPaymentArchive(studentId);
      setArchiveCache((current) => ({ ...current, [studentId]: history }));
    } catch (error) {
      setArchiveErrors((current) => ({ ...current, [studentId]: error instanceof Error ? error.message : "Не вдалося завантажити архів оплат" }));
    } finally {
      setArchiveLoadingIds((current) => current.filter((id) => id !== studentId));
    }
  };
  const paymentGroups = payments.reduce<Array<{ studentId: string; items: PaymentDemo[] }>>((groups, payment) => {
    let group = groups.find((item) => item.studentId === payment.studentId);
    if (!group) { group = { studentId: payment.studentId, items: [] }; groups.push(group); }
    group.items.push(payment);
    return groups;
  }, []).map((group) => ({
    ...group,
    items: [...group.items].sort((a, b) => {
      const subscriptionFor = (payment: PaymentDemo) => payment.subscriptionId
        ? subscriptions.find((item) => item.id === payment.subscriptionId)
        : undefined;
      const aSubscription = subscriptionFor(a);
      const bSubscription = subscriptionFor(b);
      // Any non-cancelled pack with an unused balance stays visible,
      // including a calendar-expired pack whose lessons carry forward.
      const priority = (payment: PaymentDemo, subscription: ApiStudentSubscription | undefined) => {
        if (subscription && subscription.status !== "cancelled" && (subscription.remaining_lessons ?? 0) > 0) return 0;
        if (payment.status !== "cancelled") return 1;
        return 2;
      };
      const priorityDifference = priority(a, aSubscription) - priority(b, bSubscription);
      if (priorityDifference !== 0) return priorityDifference;
      return (b.paidAt ?? b.dueDate).localeCompare(a.paidAt ?? a.dueDate);
    }),
  }));

  return <section className="paymentsLayout" data-testid="payments-workspace">
    <div className="paymentsMain">
      <section className="paymentStats">
        <article><span>Сплачено</span><strong>{money(paymentTotals.paid)}</strong><small>{paymentCounts.paid} платежів</small></article>
        <article><span>Очікується</span><strong>{money(paymentTotals.pending)}</strong><small>{paymentCounts.pending} рахунків</small></article>
        <article><span>Прострочено</span><strong>{money(paymentTotals.overdue)}</strong><small>{paymentCounts.overdue} боргів</small></article>
      </section>

      <article className="panel paymentsPanel">
        <div className="panelHead"><div><h2>Оплати учнів</h2></div><button className="primary" onClick={onOpenPaymentForm}><UiIcon name="plus" size={16} /> Нарахування</button></div>
        <div className="paymentRegistryControls">
          <label className="registrySearch"><span>Пошук</span><input data-testid="payments-search" value={query} onChange={(event) => onQueryChange(event.target.value)} placeholder="Учень, контакт або примітка" /></label>
          <label className="candidateSelect">Статус<select value={statusFilter} onChange={(event) => onStatusFilterChange(event.target.value as PaymentStatusFilter)}>
            <option value="all">Усі</option><option value="pending">Очікується</option><option value="paid">Сплачено</option><option value="refunded">Повернено</option><option value="cancelled">Скасовано</option>
          </select></label>
          <label className="candidateSelect">Прострочення<select value={overdueFilter} onChange={(event) => onOverdueFilterChange(event.target.value as PaymentOverdueFilter)}>
            <option value="all">Усі</option><option value="yes">Прострочені</option><option value="no">Без прострочення</option>
          </select></label>
          <label className="candidateSelect">Сортування<select value={sort} onChange={(event) => onSortChange(event.target.value as "newest" | "due" | "student")}>
            <option value="newest">Найновіші</option><option value="due">За датою оплати</option><option value="student">За учнем</option>
          </select></label>
        </div>
        {error && <div className="registryError" role="alert">{error}</div>}
        <div className={"paymentTable " + (loading ? "registryLoading" : "")}>
          <div className="paymentRow paymentHead"><span>Дитина / відповідальний</span><span>Абонемент</span><span>Нараховано / залишок</span><span>Наступна оплата</span><span>Статус</span><span>Дії</span></div>
          {!loading && payments.length === 0 && <div className="emptyState">{query.trim() || statusFilter !== "all" || overdueFilter !== "all" ? "За цим фільтром оплат не знайдено." : "Оплат поки немає."}</div>}
          {loading && payments.length === 0 && <div className="emptyState">Завантаження оплат…</div>}
          {paymentGroups.map((group) => {
            const expanded = expandedArchiveIds.includes(group.studentId);
            const historyPayments = archiveCache[group.studentId] ?? [];
            const primaryUnspentPayments = group.items.filter((payment) => {
              if (!payment.subscriptionId) return false;
              const subscription = subscriptions.find((item) => item.id === payment.subscriptionId);
              return Boolean(subscription && subscription.status !== "cancelled" && (subscription.remaining_lessons ?? 0) > 0);
            });
            // Always keep the latest real payment visible, even if its pack is
            // upcoming or its lesson balance has not yet been projected.
            const latestNonCancelledPayment = [...group.items]
              .filter((payment) => payment.status !== "cancelled")
              .sort((a, b) => (b.paidAt ?? b.dueDate).localeCompare(a.paidAt ?? a.dueDate))[0];
            if (latestNonCancelledPayment && !primaryUnspentPayments.some((payment) => payment.id === latestNonCancelledPayment.id)) {
              primaryUnspentPayments.push(latestNonCancelledPayment);
            }
            const totalRemainingLessons = studentBilling[group.studentId]?.total_remaining_lessons ?? subscriptions
              .filter((item) => item.student_id === group.studentId && item.status !== "cancelled")
              .reduce((total, item) => total + (item.remaining_lessons ?? 0), 0);
            const visiblePayments = expanded
              ? [...group.items, ...historyPayments.filter((item) => !group.items.some((latest) => latest.id === item.id))]
              : primaryUnspentPayments.length > 0
                ? primaryUnspentPayments
                : [group.items.find((payment) => payment.status !== "cancelled") ?? group.items[0]].filter((payment): payment is PaymentDemo => Boolean(payment));
            return <div className="paymentStudentGroup" key={group.studentId}>
              {totalRemainingLessons !== 0 && <div className="paymentStudentBalance"><b>{totalRemainingLessons < 0 ? "Борг за заняття" : "Загальний залишок занять"} · {Math.abs(totalRemainingLessons)}</b></div>}
              {visiblePayments.map((payment) => {
            const student = leads.find((lead) => lead.id === payment.studentId);
            const plan = plans.find((item) => item.id === payment.planId);
            const subscription = payment.subscriptionId ? subscriptions.find((item) => item.id === payment.subscriptionId) : undefined;
            const studentBillingSummary = studentBilling[group.studentId];
            const studentRemainingLessons = studentBillingSummary?.total_remaining_lessons ?? 0;
            const effectivePaymentStatus = payment.status === "overdue" && (studentRemainingLessons !== 1 || !studentBillingSummary?.next_due_date)
              ? "pending"
              : payment.status;
            const statusLabel = effectivePaymentStatus === "paid" ? "Сплачено" : effectivePaymentStatus === "overdue" ? "Прострочено" : effectivePaymentStatus === "refunded" ? "Повернено" : effectivePaymentStatus === "cancelled" ? "Скасовано" : "Очікується";
            const studentName = payment.studentName ?? student?.child ?? "Учень";
            const studentPhone = payment.studentPhone ?? student?.childPhone;
            const contactName = payment.contactName ?? student?.parent ?? "Не вказано";
            const contactPhone = payment.contactPhone ?? student?.phone;
            return <div id={"payment-" + payment.id} className={"paymentRow " + (focusedPaymentId === payment.id ? "paymentFocused" : "")} key={payment.id}>
              <span className="paymentIdentity"><b>{studentName}</b>{studentPhone && <small>Телефон учня · {formatPhone(studentPhone)}</small>}<small><strong>Відповідальний:</strong> {contactName}{contactPhone ? " · " + formatPhone(contactPhone) : ""}</small>{payment.paidAt && <small className="paymentHistoryMeta">Оплачено: {new Date(payment.paidAt).toLocaleDateString("uk-UA")}</small>}{subscription?.status === "expired" && (subscription.remaining_lessons ?? 0) > 0 && <small className="paymentHistoryMeta">Невикористані заняття збережені</small>}</span>
              <span className="paymentPlanCell"><b>{payment.planName ?? plan?.name ?? "—"}{plan && !plan.isActive ? <em className="inactivePlanInline">Неактивний</em> : null}</b>{subscription && <small>{subscription.status === "paused" ? "Пауза" : subscription.auto_renew ? "Автопродовження увімкнено" : "Без автопродовження"}</small>}{subscription && (() => { const included = subscription.lessons_included ?? (subscription.period_days === null ? plan?.lessons ?? null : null); const remaining = subscription.remaining_lessons ?? (included !== null ? Math.max(0, included - subscription.used_lessons) : null); return included !== null ? <small className="paymentLessonUsage">Відвідано: {subscription.used_lessons} · Залишилось: {remaining ?? "—"} із {included}</small> : null; })()}</span>
              <span className="paymentAmountCell"><b>{money(payment.adjustedAmount)}</b><small>{payment.balanceAmount > 0 ? <>Залишок: {money(payment.balanceAmount)}</> : <>Внесено: {money(Math.max(0, payment.paidAmount - payment.refundedAmount))}</>}{payment.refundedAmount > 0 ? " · повернено " + money(payment.refundedAmount) : ""}{payment.creditAmount > 0 ? " · переплата " + money(payment.creditAmount) : ""}</small>{payment.creditAmount > 0 && <em className="paymentCreditHint">Переплата залишається в межах цієї оплати й не переноситься на наступний абонемент</em>}</span>
              <span className="paymentDueCell"><small className="paymentMobileLabel">Наступна оплата</small>{payment.id === latestNonCancelledPayment?.id && studentRemainingLessons === 1 && studentBillingSummary?.next_due_date ? new Date(studentBillingSummary.next_due_date + "T00:00:00").toLocaleDateString("uk-UA") : payment.balanceAmount > 0 && payment.dueDate ? new Date(payment.dueDate+"T00:00:00").toLocaleDateString("uk-UA") : "—"}</span>
              <span className={"paymentStatus " + effectivePaymentStatus}>{statusLabel}</span>
              <div className="paymentActions">
                {payment.balanceAmount > 0 && payment.status !== "cancelled" && <button className="primary" onClick={() => onOpenPaymentAction(payment, "partial")}>Прийняти оплату</button>}
                {payment.status !== "cancelled" && <details className="paymentMore">
                  <summary>Інші дії</summary>
                  <div>
                {payment.paidAmount - payment.refundedAmount > 0 && <button className="link" onClick={() => onOpenPaymentAction(payment, "refund")}>Повернути кошти</button>}
                <button className="link" onClick={() => onOpenPaymentAction(payment, "adjustment")}>Змінити суму</button>
                {subscription && subscription.status !== "cancelled" && <button className="link" onClick={() => onToggleAutoRenew(subscription.id, !subscription.auto_renew)}>{subscription.auto_renew ? "Вимкнути автопродовження" : "Увімкнути автопродовження"}</button>}
                {subscription && ["active", "paused"].includes(subscription.status) && plans.some((item) => item.isActive && item.id !== subscription.plan_id) && <button className="link" onClick={() => onOpenPlanChange(subscription.id)}>Змінити тариф</button>}
                {subscription?.status === "paused" ? <button className="link" onClick={() => onResumeSubscription(subscription.id)}>Відновити</button> : subscription && subscription.status === "active" ? <button className="link" onClick={() => onPauseSubscription(subscription.id)}>Пауза</button> : null}
                  </div>
                </details>}
              </div>
            </div>;
              })}
              {(!archiveCache[group.studentId] || historyPayments.length > 1) && <button className="paymentArchiveToggle" type="button" aria-expanded={expanded} onClick={() => void togglePaymentArchive(group.studentId)}>
                {archiveLoadingIds.includes(group.studentId) ? "Завантаження архіву…" : expanded ? "Згорнути архів" : "Архів оплат"}
                {!archiveLoadingIds.includes(group.studentId) && historyPayments.length > 1 ? " · " + (historyPayments.length - 1) : ""}
              </button>}
              {expanded && archiveCache[group.studentId] && historyPayments.length <= 1 && <small className="paymentArchiveEmpty">Попередніх оплат немає</small>}
              {archiveErrors[group.studentId] && <small className="paymentArchiveError">{archiveErrors[group.studentId]}</small>}
            </div>;
          })}
        </div>
        {(pageOffset > 0 || pageTotal > pageLimit) && <div className="registryPager" aria-label="Сторінки оплат">
          <span>{pageTotal === 0 ? "0" : `${pageOffset + 1}–${Math.min(pageOffset + pageLimit, pageTotal)}`} з {pageTotal}</span>
          <div><button disabled={loading || pageOffset === 0} onClick={onPreviousPage}><UiIcon name="back" size={16} /> Назад</button><button disabled={loading || pageOffset + pageLimit >= pageTotal} onClick={onNextPage}>Далі <UiIcon name="forward" size={16} /></button></div>
        </div>}
      </article>
    </div>

    <aside className="paymentsSide">
      <article className="panel tariffPanel">
        <div className="panelHead"><div><h2>Тарифи</h2></div><div className="miniActions"><span className="counter">{activePlans.length}</span>{canManagePlans && <button className="link" onClick={onOpenPlanCreate}><UiIcon name="plus" size={16} /> Новий тариф</button>}</div></div>
        <div className="planCards">
          {activePlans.map((plan) => <div className="planCard tariffCard" key={plan.id}>
            <div><b>{plan.name}</b><span>{[plan.days ? plan.days + " днів" : "", plan.lessons ? plan.lessons + " відвідувань" : ""].filter(Boolean).join(" · ")}</span></div>
            <div className="tariffCardRight"><strong>{plan.price ? money(plan.price) : "Індивідуально"}</strong>{canManagePlans && <button className="tariffEditButton" type="button" title="Редагувати тариф" aria-label={"Редагувати " + plan.name} onClick={() => void onOpenPlanEdit(plan)}><UiIcon name="edit" size={13} /></button>}</div>
          </div>)}
          {activePlans.length === 0 && <div className="emptyState compactEmpty">Активних тарифів немає.</div>}
        </div>
        {inactivePlans.length > 0 && <div className="inactiveTariffs">
          <button className="inactiveTariffsToggle" type="button" onClick={onToggleInactivePlans}><span>Неактивні</span><small>{inactivePlans.length}</small><i>{showInactivePlans ? "↑" : "↓"}</i></button>
          {showInactivePlans && <div className="planCards inactivePlanCards">{inactivePlans.map((plan) => <div className="planCard tariffCard inactive" key={plan.id}>
            <div><b>{plan.name}<em>Неактивний</em></b><span>{[plan.days ? plan.days + " днів" : "", plan.lessons ? plan.lessons + " відвідувань" : ""].filter(Boolean).join(" · ")}</span></div>
            <div className="tariffCardRight"><strong>{plan.price ? money(plan.price) : "Індивідуально"}</strong>{canManagePlans && <button className="tariffEditButton" type="button" title="Редагувати тариф" aria-label={"Редагувати " + plan.name} onClick={() => void onOpenPlanEdit(plan)}><UiIcon name="edit" size={13} /></button>}</div>
          </div>)}</div>}
        </div>}
      </article>
    </aside>
  </section>;
}
