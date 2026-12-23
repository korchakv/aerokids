import { tariffTitle } from "../billing/BillingControl";
import { UiIcon } from "../../components/UiIcon";
import { DialogSurface } from "../../components/DialogSurface";
import type { ApiAuditEvent, ApiStudentSubscription } from "../../api";
import type { EntityId, Lead } from "../leads/model";
import type { PlanDemo } from "./model";

type PaymentActionType = "partial" | "refund" | "adjustment";
type PaymentMethod = "cash" | "card" | "bank";
type AdjustmentDirection = "decrease" | "increase";

type BillingDialogsProps = {
  plans: PlanDemo[];
  subscriptions: ApiStudentSubscription[];
  activeStudents: Pick<Lead, "id" | "child" | "parent">[];
  paymentError: string;
  topUpAmount: string;
  onTopUpAmount: (value: string) => void;
  money: (value: number) => string;

  showPlanForm: boolean;
  planEditId: EntityId | null;
  planName: string;
  planPrice: string;
  planLessons: string;
  planActive: boolean;
  planSaving: boolean;
  planHistory: ApiAuditEvent[];
  planHistoryLoading: boolean;
  planHistoryOpen: boolean;
  tariffHistoryDetail: (event: ApiAuditEvent) => string;
  onClosePlanForm: () => void;
  onPlanNameChange: (value: string) => void;
  onPlanPriceChange: (value: string) => void;
  onPlanLessonsChange: (value: string) => void;
  onPlanActiveChange: (value: boolean) => void;
  onSavePlan: () => void | Promise<void>;
  onTogglePlanHistory: () => void | Promise<void>;

  showPaymentForm: boolean;
  paymentStudentId: EntityId;
  paymentPlanId: EntityId;
  paymentSaving: boolean;
  onClosePaymentForm: () => void;
  onPaymentStudentChange: (value: EntityId) => void;
  onPaymentPlanChange: (value: EntityId) => void;
  onCreatePayment: () => void | Promise<void>;

  paymentActionId: EntityId | null;
  paymentContext: string;
  paymentActionType: PaymentActionType | null;
  paymentActionAmount: string;
  paymentActionReason: string;
  paymentActionReduceCharge: boolean;
  paymentActionMethod: PaymentMethod;
  paymentAdjustmentDirection: AdjustmentDirection;
  paymentActionSaving: boolean;
  onClosePaymentAction: () => void;
  onPaymentActionAmountChange: (value: string) => void;
  onPaymentActionReasonChange: (value: string) => void;
  onPaymentActionReduceChargeChange: (value: boolean) => void;
  onPaymentActionMethodChange: (value: PaymentMethod) => void;
  onPaymentAdjustmentDirectionChange: (value: AdjustmentDirection) => void;
  onSubmitPaymentAction: () => void | Promise<void>;

  planChangeSubscriptionId: EntityId | null;
  planChangePlanId: EntityId | "";
  planChangeReason: string;
  planChangeSaving: boolean;
  planChangeResult: string;
  onClosePlanChange: () => void;
  onPlanChangePlanIdChange: (value: EntityId | "") => void;
  onPlanChangeReasonChange: (value: string) => void;
  onSubmitPlanChange: () => void | Promise<void>;

  pauseSubscriptionId: EntityId | null;
  pauseStart: string;
  pauseResumeOn: string;
  pauseNote: string;
  onClosePause: () => void;
  onPauseStartChange: (value: string) => void;
  onPauseResumeOnChange: (value: string) => void;
  onPauseNoteChange: (value: string) => void;
  onSubmitPause: () => void | Promise<void>;
};

function digitsOnly(value: string): string {
  return value.replace(/\D/g, "").replace(/^0+(?=\d)/, "");
}

export function BillingDialogs({
  plans,
  subscriptions,
  activeStudents,
  money,
  paymentError, topUpAmount, onTopUpAmount,
  showPlanForm,
  planEditId,
  planName,
  planPrice,
  planLessons,
  planActive,
  planSaving,
  planHistory,
  planHistoryLoading,
  planHistoryOpen,
  tariffHistoryDetail,
  onClosePlanForm,
  onPlanNameChange,
  onPlanPriceChange,
  onPlanLessonsChange,
  onPlanActiveChange,
  onSavePlan,
  onTogglePlanHistory,
  showPaymentForm,
  paymentStudentId,
  paymentPlanId,
  paymentSaving,
  onClosePaymentForm,
  onPaymentStudentChange,
  onPaymentPlanChange,
  onCreatePayment,
  paymentActionId,
  paymentContext,
  paymentActionType,
  paymentActionAmount,
  paymentActionReason,
  paymentActionReduceCharge,
  paymentActionMethod,
  paymentAdjustmentDirection,
  paymentActionSaving,
  onClosePaymentAction,
  onPaymentActionAmountChange,
  onPaymentActionReasonChange,
  onPaymentActionReduceChargeChange,
  onPaymentActionMethodChange,
  onPaymentAdjustmentDirectionChange,
  onSubmitPaymentAction,
  planChangeSubscriptionId,
  planChangePlanId,
  planChangeReason,
  planChangeSaving,
  planChangeResult,
  onClosePlanChange,
  onPlanChangePlanIdChange,
  onPlanChangeReasonChange,
  onSubmitPlanChange,
  pauseSubscriptionId,
  pauseStart,
  pauseResumeOn,
  pauseNote,
  onClosePause,
  onPauseStartChange,
  onPauseResumeOnChange,
  onPauseNoteChange,
  onSubmitPause,
}: BillingDialogsProps) {
  const pricedActivePlans = plans.filter((plan) => plan.isActive && plan.price > 0 && !!plan.lessons);

  return <>
    {showPlanForm && <div className="modalBackdrop" data-testid="plan-dialog">
      <DialogSurface aria-label="Тариф" className="groupModal tariffEditModal" onClick={(event) => event.stopPropagation()}>
        <button type="button" className="drawerClose" aria-label="Закрити" onClick={onClosePlanForm}><UiIcon name="x" /></button>
        <h2>{planEditId ? "Редагувати тариф" : "Новий тариф"}</h2>
        {planEditId && <p className="modalIntro">Зміни діятимуть для нових оплат.</p>}
        <label>Назва<input value={planName} onChange={(event) => onPlanNameChange(event.target.value)} placeholder="8 занять" /></label>
        <div className="formTwo">
          <label>Ціна, грн<input type="text" inputMode="numeric" pattern="[0-9]*" placeholder="2000" value={planPrice} onChange={(event) => onPlanPriceChange(digitsOnly(event.target.value))} /></label>
        </div>
        <label>Кількість занять<input type="text" inputMode="numeric" pattern="[0-9]*" placeholder="8" value={planLessons} onChange={(event) => onPlanLessonsChange(digitsOnly(event.target.value))} /><small className="fieldHint">Заняття не мають терміну дії.</small></label>
        {planEditId && <label className="toggleRow"><input type="checkbox" checked={planActive} onChange={(event) => onPlanActiveChange(event.target.checked)} /><span><b>Активний тариф</b><small>Неактивний тариф не можна призначити новому учню, але чинні абонементи залишаються в історії та довикористовуються.</small></span></label>}
        <button className="primary full" disabled={planSaving || !planName.trim() || planPrice === "" || !planLessons} onClick={() => void onSavePlan()}>{planSaving ? "Зберігаємо…" : planEditId ? "Зберегти зміни" : "Створити тариф"}</button>
        {planEditId && <div className="tariffHistoryWrap">
          <button className="subtleHistoryAction" type="button" disabled={planHistoryLoading} onClick={() => void onTogglePlanHistory()}>{planHistoryLoading ? "Завантажуємо…" : planHistoryOpen ? "Сховати історію змін" : "Історія змін тарифу"}</button>
          {planHistoryOpen && <div className="tariffHistoryList">
            {planHistory.length === 0 && <small>Змін цього тарифу ще не було.</small>}
            {planHistory.map((event) => <div key={event.id}><span>{new Date(event.created_at).toLocaleString("uk-UA", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" })}</span><b>{event.event_type === "subscription_plan.created" ? "Створено" : "Змінено"}</b><small>{tariffHistoryDetail(event)}</small></div>)}
          </div>}
        </div>}
      </DialogSurface>
    </div>}

    {showPaymentForm && <div className="modalBackdrop" data-testid="payment-create-dialog">
      <DialogSurface aria-label="Нова оплата" className="groupModal" onClick={(event) => event.stopPropagation()}>
        <button type="button" className="drawerClose" aria-label="Закрити" onClick={onClosePaymentForm}><UiIcon name="x" /></button>
        <h2>Нова оплата</h2>
        {activeStudents.length > 0 && pricedActivePlans.length > 0 && <>
        <label>Учень<select value={paymentStudentId} onChange={e => onPaymentStudentChange(e.target.value)}>
          <option value="" disabled>Оберіть учня</option>
          {activeStudents.map(s => <option key={s.id} value={s.id}>{s.child}{s.parent ? " · " + s.parent : ""}</option>)}
        </select></label>
        <label>Тариф<select value={paymentPlanId} onChange={(event) => onPaymentPlanChange(event.target.value)}>{pricedActivePlans.map((plan) => <option value={plan.id} key={plan.id}>{tariffTitle(plan.name)} · {money(plan.price)}</option>)}</select></label>
        <label>Внесено, грн<input type="text" inputMode="decimal" value={topUpAmount} onChange={e => {
          const value = e.target.value.replace(",", ".");
          if (/^\d*(\.\d{0,2})?$/.test(value)) onTopUpAmount(value);
        }}/></label>
        <label>Спосіб<select value={paymentActionMethod} onChange={e => onPaymentActionMethodChange(e.target.value as PaymentMethod)}>
          <option value="card">Картка</option><option value="cash">Готівка</option><option value="bank">Переказ</option>
        </select></label>
        {paymentError && <p role="alert">{paymentError}</p>}
        </>}
        {activeStudents.length === 0 && <div className="formNotice">Спочатку зарахуйте хоча б одного учня.</div>}
        {pricedActivePlans.length === 0 && <div className="formNotice">Виберіть тариф із ціною та кількістю занять.</div>}
        {activeStudents.length > 0 && pricedActivePlans.length > 0 && <button className="primary full"
          disabled={paymentSaving || !paymentStudentId || !paymentPlanId || !(Number(topUpAmount)>0)}
          onClick={() => void onCreatePayment()}>{paymentSaving ? "Зберігаємо…" : "Записати оплату"}</button>}
      </DialogSurface>
    </div>}

    {paymentActionId && paymentActionType && <div className="modalBackdrop" data-testid="payment-action-dialog">
      <DialogSurface aria-label="Операція з оплатою" className="groupModal" onClick={(event) => event.stopPropagation()}>
        <button type="button" className="drawerClose" aria-label="Закрити" onClick={onClosePaymentAction}><UiIcon name="x" /></button>
        {paymentError && <p role="alert">{paymentError}</p>}
        <h2>{paymentActionType === "partial" ? "Прийняти оплату" : paymentActionType === "refund" ? "Повернення коштів" : "Коригування нарахування"}</h2>
        <p className="modalIntro">{paymentContext}</p>
        <label>Сума<input type="text" inputMode="decimal" value={paymentActionAmount} onChange={(event) => onPaymentActionAmountChange(event.target.value.replace(/[^0-9.,]/g, "").replace(",", "."))} placeholder="0" /></label>
        {paymentActionType === "partial" && <label>Спосіб<select value={paymentActionMethod} onChange={(event) => onPaymentActionMethodChange(event.target.value as PaymentMethod)}><option value="card">Картка</option><option value="cash">Готівка</option><option value="bank">Переказ</option></select></label>}
        {paymentActionType === "adjustment" && <label>Тип коригування<select value={paymentAdjustmentDirection} onChange={(event) => onPaymentAdjustmentDirectionChange(event.target.value as AdjustmentDirection)}><option value="decrease">Зменшити нарахування</option><option value="increase">Збільшити нарахування</option></select></label>}
        <label>{paymentActionType === "refund" ? "Причина повернення" : paymentActionType === "adjustment" ? "Причина коригування" : "Коментар"}<textarea value={paymentActionReason} onChange={(event) => onPaymentActionReasonChange(event.target.value)} placeholder={paymentActionType === "refund" ? "Наприклад: перерахунок за невикористані заняття" : "Необов’язково"} /></label>
        {paymentActionType === "refund" && <>
          <div className="formNotice">За замовчуванням фіксуємо повернення грошей, але не змінюємо початкову вартість абонемента. Увімкніть опцію лише тоді, коли потрібно також зменшити саме нарахування.</div>
          <label className="toggleRow"><input type="checkbox" checked={paymentActionReduceCharge} onChange={(event) => onPaymentActionReduceChargeChange(event.target.checked)} /><span>Одночасно зменшити суму нарахування на суму повернення<small>Не позначайте для повернення дубльованого платежу — початкова вартість абонемента має залишитися незмінною.</small></span></label>
        </>}
        <button className="primary full" disabled={paymentActionSaving || !paymentActionAmount} onClick={() => void onSubmitPaymentAction()}>{paymentActionSaving ? "Зберігаємо…" : paymentActionType === "partial" ? "Прийняти оплату" : paymentActionType === "refund" ? "Підтвердити повернення" : "Зберегти коригування"}</button>
      </DialogSurface>
    </div>}

    {planChangeSubscriptionId && <div className="modalBackdrop" data-testid="plan-change-dialog">
      <DialogSurface aria-label="Зміна тарифу" className="groupModal tariffChangeModal" onClick={(event) => event.stopPropagation()}>
        <button type="button" className="drawerClose" aria-label="Закрити" onClick={onClosePlanChange}><UiIcon name="x" /></button>
        <h2>Змінити тариф</h2>
        {!planChangeResult ? <>
          <div className="formNotice">Вже використані заняття залишаться за старою ціною. Лише невикористані заняття поточного періоду перерахуються за новою ціною. Різниця стане кредитом або боргом.</div>
          <label>Новий тариф<select value={planChangePlanId} onChange={(event) => onPlanChangePlanIdChange(event.target.value)}>{plans.filter((plan) => plan.isActive && plan.id !== subscriptions.find((item) => item.id === planChangeSubscriptionId)?.plan_id).map((plan) => <option value={plan.id} key={plan.id}>{tariffTitle(plan.name)} · {money(plan.price)} · {[plan.days ? plan.days + " днів" : "", plan.lessons ? plan.lessons + " відв." : ""].filter(Boolean).join(" / ")}</option>)}</select></label>
          <label>Причина зміни<textarea value={planChangeReason} onChange={(event) => onPlanChangeReasonChange(event.target.value)} maxLength={300} placeholder="Коротко: чому тариф змінюється з поточного періоду" /></label>
          <button className="primary full" disabled={planChangeSaving || !planChangePlanId || !planChangeReason.trim()} onClick={() => void onSubmitPlanChange()}>{planChangeSaving ? "Перераховуємо…" : "Змінити і перерахувати"}</button>
        </> : <div className="tariffChangeSuccess"><b><UiIcon name="check" /> Перераховано</b><p>{planChangeResult}</p><button className="primary full" onClick={onClosePlanChange}>Закрити</button></div>}
      </DialogSurface>
    </div>}

    {pauseSubscriptionId && <div className="modalBackdrop" data-testid="subscription-pause-dialog">
      <DialogSurface aria-label="Пауза абонемента" className="groupModal" onClick={(event) => event.stopPropagation()}>
        <button type="button" className="drawerClose" aria-label="Закрити" onClick={onClosePause}><UiIcon name="x" /></button>
        <h2>Поставити на паузу</h2>
        <label>Пауза з<input type="date" value={pauseStart} onChange={(event) => onPauseStartChange(event.target.value)} /></label>
        <label>Відновити з<input type="date" value={pauseResumeOn} min={pauseStart} onChange={(event) => onPauseResumeOnChange(event.target.value)} /><small className="fieldHint">Можна залишити порожнім і відновити вручну пізніше.</small></label>
        <label>Причина<textarea value={pauseNote} onChange={(event) => onPauseNoteChange(event.target.value)} placeholder="Канікули, хвороба, поїздка…" /></label>
        <div className="formNotice">Після відновлення кінець абонемента автоматично посунеться на фактичну кількість днів паузи.</div>
        <button className="primary full" onClick={() => void onSubmitPause()}>Поставити на паузу</button>
      </DialogSurface>
    </div>}
  </>;
}
