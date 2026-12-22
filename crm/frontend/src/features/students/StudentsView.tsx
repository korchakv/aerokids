import { DialogSurface } from "../../components/DialogSurface";
import { UiIcon } from "../../components/UiIcon";
import { useEffect, useState } from "react";
import { cleanSpaces, personNameError, uaPhoneError, normalizeUaPhone, formatUaPhone } from "../../utils/contact";
import { AuditHistory } from "../../components/AuditHistory";
import { apiGet, type ApiAuditEvent, type ApiLeadComment, type Session } from "../../api";
import type { EntityId, Lead } from "../leads/model";
import type { GroupItem } from "../groups/types";
import type { WorkspaceStudent } from "../../api";
import type { PaymentDemo } from "../billing/model";
import { ColumnPicker, loadColumns, PrimaryContactPicker, StudentQuickEditor, type ContactChoice, type QuickField } from "./StudentRegistryTools";

export type StudentLifecycleLabel = "Активний" | "Пауза" | "Архів";
export type StudentFilter = "all" | "active" | "paused" | "archived";

type StudentsViewProps = {
  students: Lead[];
  preferenceKey: string;
  contactIssuesOnly: boolean;
  onContactIssuesChange: (checked: boolean) => void;
  onQuickEdit?: (student: Lead, field: QuickField, value: string) => Promise<void>;
  onLoadContacts?: (studentId: EntityId) => Promise<ContactChoice[]>;
  onSetPrimary?: (studentId: EntityId, contactId: string) => Promise<void>;
  totalStudents: number;
  groupedStudents: number;
  pausedStudents: number;
  groupCount: number;
  studentFilter: StudentFilter;
  onFilterChange: (filter: StudentFilter) => void;
  query: string;
  onQueryChange: (value: string) => void;
  pageTotal: number;
  pageLimit: number;
  pageOffset: number;
  loading: boolean;
  error: string;
  onPreviousPage: () => void;
  onNextPage: () => void;
  studentStates: Record<EntityId, StudentLifecycleLabel>;
  groupForStudent: (studentId: EntityId) => GroupItem | undefined;
  billingStates?: import("../billing/BillingControl").Control["states"];
  studentBilling: Record<EntityId, WorkspaceStudent["billing"]>;
  payments: PaymentDemo[];
  showBilling: boolean;
  onOpenStudent: (studentId: EntityId, currentGroupId: EntityId | null) => void;
  onOpenAttendance: (studentId: EntityId, groupId: EntityId) => void;
  onOpenPayments: (studentId: EntityId) => void;
  onOpenGroup: (groupId: EntityId) => void;
};

function formatBillingDate(value: string | null | undefined) {
  if (!value) return "Не заплановано";
  const [year, month, day] = value.slice(0, 10).split("-").map(Number);
  if (!year || !month || !day) return "Не заплановано";
  return new Intl.DateTimeFormat("uk-UA", { day: "numeric", month: "short", year: "numeric" })
    .format(new Date(year, month - 1, day));
}

export function StudentsView(props: StudentsViewProps) {
  const { students,totalStudents,groupedStudents,pausedStudents,groupCount,studentFilter,onFilterChange,query,onQueryChange,pageTotal,pageLimit,pageOffset,loading,error,onPreviousPage,onNextPage,studentStates,groupForStudent,studentBilling,payments,showBilling,onOpenStudent,onOpenAttendance,onOpenPayments,onOpenGroup } = props;
  const { preferenceKey, contactIssuesOnly, onContactIssuesChange, onQuickEdit, onLoadContacts, onSetPrimary } = props;
  const [columns, setColumns] = useState(() => loadColumns(preferenceKey));
  const [editing, setEditing] = useState<EntityId | null>(null);
  const [contactEditor, setContactEditor] = useState<{ id: EntityId; options: ContactChoice[] } | null>(null);
  const [contactLoading, setContactLoading] = useState<EntityId | null>(null);
  const [contactError, setContactError] = useState("");
  const issueLabels = {
    missing_contact: "Немає контакту", invalid_phone: "Перевірте номер телефону",
    multiple_primary: "Кілька основних контактів",
  };
  const money = (v:number) => new Intl.NumberFormat("uk-UA",{style:"currency",currency:"UAH",maximumFractionDigits:0}).format(v);
  const groups = new Map<string,{id:EntityId|null;name:string;schedule?:string;location?:string;students:Lead[]}>();
  for (const student of students) {
    const group=groupForStudent(student.id), id=student.groupId??group?.id??null, name=student.groupName??group?.name??"Без групи", key=id??"__none__";
    if(!groups.has(key)) groups.set(key,{id,name,schedule:group?.schedule,location:group?.location,students:[]});
    groups.get(key)!.students.push(student);
  }
  const sections=[...groups.values()].filter(g=>g.id!==null).sort((a,b)=>a.name.localeCompare(b.name,"uk"));
  const noGroup=groups.get("__none__");
  const renderStudent=(student:Lead)=>{
    const group=groupForStudent(student.id), groupId=student.groupId??group?.id??null, state=studentStates[student.id]??"Активний", billing=studentBilling[student.id];
    const finance = props.billingStates?.[student.id];
    const payment=payments.filter(p=>p.studentId===student.id&&p.status!=="cancelled").sort((a,b)=>(b.dueDate||"").localeCompare(a.dueDate||""))[0];
    const remaining=finance?.balance??billing?.total_remaining_lessons??(billing?.lessons_included!=null&&billing.lessons_used!=null?Math.max(0,billing.lessons_included-billing.lessons_used):null);
    const paymentLabel=payment?(payment.balanceAmount>0?(payment.status==="overdue"?"Борг":"Очікується"):"Оплачено"):"Немає нарахувань";
    return <article className="studentGroupCard" key={student.id}>
      <div className="studentGroupCardMain">
        <button className="studentGroupIdentity" onClick={()=>onOpenStudent(student.id,groupId)}>
          <span className="studentGroupAvatar">{student.child?.[0]??"?"}</span>
          <span className="studentGroupName"><b>{student.child}</b><small>{student.age ? student.age + " років" : "Вік не вказано"}</small></span>
        </button>
        <span className={"studentState "+state.toLowerCase()}>{state}</span>
      </div>
      <div className="studentGroupFacts">
        {columns.filter(column => column.shown).map(({ id }) => {
          switch (id) {
            case "group": return <div className="studentGroupFact" key={id}><small>Група й розклад</small><b>{student.groupName ?? group?.name ?? "Без групи"}</b>{group?.schedule && <span>{group.schedule}</span>}</div>;
            case "contact": return <div className="studentGroupFact" key={id}><small>Відповідальна особа</small><b>{student.parent || "Не вказано"}</b>{student.phone && <a href={"tel:" + (normalizeUaPhone(student.phone) ?? student.phone)}>{formatUaPhone(student.phone)}</a>}</div>;
            case "subscription": return <div className="studentGroupFact" key={id}><small>Абонемент</small><b>{remaining == null ? "Не задано" : (remaining < 0 ? "Борг · " : "Оплачено наперед · ") + Math.abs(remaining) + " зан."}</b></div>;
            case "payment": return showBilling && <div className="studentGroupFact" key={id}><small>Оплата</small><b>{finance?.label ?? paymentLabel}</b>{finance?.amount ? <span>До сплати · {money(finance.amount/100)}</span> : !finance && payment && <span>{payment.balanceAmount > 0 ? "Залишок " + money(payment.balanceAmount) : "Сплачено " + money(payment.paidAmount || payment.adjustedAmount)}</span>}</div>;
            case "due": return showBilling && <div className="studentGroupFact" key={id}><small>Наступна оплата</small><b>{formatBillingDate(finance ? finance.due : billing?.next_due_date)}</b>{payment?.planName && <span>{payment.planName}</span>}</div>;
          }
        })}
      </div>
      {!!student.contactIssues?.length && <ul className="studentIssueList">
        {student.contactIssues.map(issue => <li key={issue}>{issueLabels[issue]}</li>)}
      </ul>}
      <div className="studentGroupActions">
        {onQuickEdit && <button type="button" onClick={() => setEditing(editing === student.id ? null : student.id)}>Швидке редагування</button>}
        {student.contactIssues?.includes("multiple_primary") && onLoadContacts && onSetPrimary &&
          <button type="button" disabled={contactLoading !== null} onClick={async () => {
            setContactLoading(student.id);
            setContactError("");
            try { setContactEditor({ id: student.id, options: await onLoadContacts(student.id) }); }
            catch (err) { setContactError(err instanceof Error ? err.message : "Не вдалося завантажити контакти."); }
            finally { setContactLoading(null); }
          }}>{contactLoading === student.id ? "Завантажуємо контакти…" : "Вибрати основний контакт"}</button>}
        {groupId&&<button onClick={()=>onOpenAttendance(student.id,groupId)}>Відвідування <UiIcon name="forward" size={15} /></button>}
        {showBilling&&<button onClick={()=>onOpenPayments(student.id)}>Оплати <UiIcon name="forward" size={15} /></button>}
      </div>
      {editing === student.id && onQuickEdit && <StudentQuickEditor student={student} onSave={onQuickEdit} onClose={() => setEditing(null)} />}
      {contactEditor?.id === student.id && onSetPrimary && <PrimaryContactPicker key={student.id} contacts={contactEditor.options}
        onSave={id => onSetPrimary(student.id, id)} onClose={() => setContactEditor(null)} />}
      <details className="studentGroupMore"><summary>Додаткова інформація</summary>
        <div className="studentGroupMoreGrid">
          <span><small>Телефон дитини</small><b>{student.childPhone||"Не вказано"}</b></span>
          {showBilling && <span><small>Тариф</small><b>{payment?.planName??"Не задано"}</b></span>}
          {showBilling && <span><small>Сума останнього платежу</small><b>{payment?money(payment.paidAmount||0):"—"}</b></span>}
          {showBilling && <span><small>Дата нарахування</small><b>{formatBillingDate(payment?.dueDate)}</b></span>}
        </div>
        {student.comment&&<p className="studentGroupComment">{student.comment}</p>}
      </details>
    </article>;
  };
  return <section className="studentsLayout studentsGroupedLayout" data-testid="students-workspace">
    <article className="panel studentsPanel">
      <div className="panelHead studentRegistryHead"><h2>Учні · {totalStudents}</h2>
        <div className="registryToolbar"><label className="registrySearch"><span>Пошук</span><input value={query} onChange={e=>onQueryChange(e.target.value)} placeholder="Ім’я або телефон"/></label>
          <div className="filters">
            <button className={"chip "+(studentFilter==="all"?"active":"")} onClick={()=>onFilterChange("all")}>Усі</button>
            <button className={"chip "+(studentFilter==="active"?"active":"")} onClick={()=>onFilterChange("active")}>Активні</button>
            <button className={"chip "+(studentFilter==="paused"?"active":"")} onClick={()=>onFilterChange("paused")}>Пауза</button>
            <button className={"chip "+(studentFilter==="archived"?"active":"")} onClick={()=>onFilterChange("archived")}>Архів</button>
          </div>
        <button type="button" className={"chip " + (contactIssuesOnly ? "active" : "")}
          aria-pressed={contactIssuesOnly} onClick={() => onContactIssuesChange(!contactIssuesOnly)}>Помилки в контактах</button>
        <ColumnPicker columns={columns} showBilling={showBilling} onChange={next => {
          setColumns(next);
          try { localStorage.setItem(preferenceKey, JSON.stringify(next)); } catch { /* Preferences are usable for this session. */ }
        }} />
        </div>
      </div>
      {(error || contactError) && <div className="registryError" role="alert">{error || contactError}</div>}
      <div className={loading?"registryLoading":""}>
        {loading&&students.length===0&&<div className="emptyState">Завантаження учнів…</div>}
        {!loading&&students.length===0&&<div className="emptyState">{contactIssuesOnly ? "За цими фільтрами проблем із контактами не знайдено." : "За цим фільтром учнів немає."}</div>}
        {sections.map(section=><section className="studentGroupSection" key={section.id}>
          <header className="studentGroupSectionHead"><div><b>{section.name}</b><small>{section.students.length} учнів{section.schedule?" · "+section.schedule:""}{section.location?" · "+section.location:""}</small></div><button onClick={()=>section.id&&onOpenGroup(section.id)}>Відкрити групу <UiIcon name="forward" size={15} /></button></header>
          <div className="studentGroupCards">{section.students.map(renderStudent)}</div>
        </section>)}
        {noGroup&&noGroup.students.length>0&&<section className="studentGroupSection studentUngroupedSection"><header className="studentGroupSectionHead"><div><b>Без групи</b><small>{noGroup.students.length} учнів</small></div></header><div className="studentGroupCards">{noGroup.students.map(renderStudent)}</div></section>}
      </div>
      {(pageOffset > 0 || pageTotal > pageLimit) && <div className="registryPager" aria-label="Сторінки учнів"><span>{pageTotal===0?"0":`${pageOffset+1}–${Math.min(pageOffset+pageLimit,pageTotal)}`} з {pageTotal}</span><div><button disabled={loading||pageOffset===0} onClick={onPreviousPage}><UiIcon name="back" size={16} /> Назад</button><button disabled={loading||pageOffset+pageLimit>=pageTotal} onClick={onNextPage}>Далі <UiIcon name="forward" size={16} /></button></div></div>}
    </article>
    <aside className="studentSummary panel"><h2>Огляд</h2><div className="summaryMetric"><span>У групах</span><strong>{groupedStudents}</strong></div><div className="summaryMetric"><span>На паузі</span><strong>{pausedStudents}</strong></div><div className="summaryMetric"><span>Груп</span><strong>{groupCount}</strong></div></aside>
  </section>;
}

function StudentComments({ student, session, apiEnabled }: { student: Lead; session: Session | null; apiEnabled: boolean }) {
  const [comments, setComments] = useState<ApiLeadComment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let cancelled = false;
    setComments([]); setError(""); setLoading(true);
    if (!apiEnabled) { setLoading(false); return; }
    if (!session) { setError("Увійдіть у CRM повторно."); setLoading(false); return; }
    apiGet<ApiLeadComment[]>(`/students/${student.id}/lead-comments`, session)
      .then(items => { if (!cancelled) setComments(items); })
      .catch(() => { if (!cancelled) setError("Не вдалося завантажити коментарі."); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [student.id, session?.accessToken, session?.organizationId, apiEnabled, retry]);
  const labels: Record<ApiLeadComment["kind"], string> = { registration: "Реєстрація", repeat_intake: "Повторне звернення", call: "Після дзвінка", trial: "Пробне заняття", note: "Коментар" };
  return <section className="leadCommentHistory" aria-label="Історія коментарів учня">
    <header><b>Історія коментарів</b><small>Коментарі із заявки та пробних занять</small></header>
    {loading ? <p role="status">Завантажуємо історію…</p> : error ? <div role="alert"><p>{error}</p><button type="button" className="search" onClick={() => setRetry(value => value + 1)}>Спробувати ще раз</button></div> : comments.length ? <ol>
      {comments.slice().reverse().map(comment => <li key={comment.id}>
        <div className="leadCommentMeta"><span className="leadCommentKind">{labels[comment.kind] ?? "Коментар"}</span>{comment.author_name && <span>{comment.author_name}</span>}<time dateTime={comment.created_at}>{new Date(comment.created_at).toLocaleString("uk-UA", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })}</time>{comment.updated_at !== comment.created_at && <small> · змінено</small>}</div>
        <div className="leadCommentBody"><p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{comment.body}</p></div>
      </li>)}
    </ol> : student.comment ? <div className="leadCommentBody"><p style={{ whiteSpace: "pre-wrap" }}>{student.comment}</p></div> : <p className="leadCommentsEmpty">Коментарів ще немає.</p>}
  </section>;
}

function StudentDetailsEditor({ student, onSave, onClose }: { student: Lead; onSave: (student: Lead) => Promise<void>; onClose: () => void }) {
  const [draft, setDraft] = useState<Lead>(() => {
    const parts = student.child.trim().split(/\s+/);
    return { ...student, firstName: student.firstName ?? parts[0], lastName: student.lastName ?? parts.slice(1).join(" "), parent: student.parent === "Контакт не вказано" ? "" : student.parent };
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const change = (value: Partial<Lead>) => setDraft({ ...draft, ...value });
  return <form className="leadEditPanel" aria-label="Редагування даних учня" onSubmit={async (event) => {
    event.preventDefault();
    if (saving) return;
    const validation = personNameError(draft.firstName ?? "", "Ім’я дитини")
      || (draft.lastName?.trim() ? personNameError(draft.lastName, "Прізвище дитини") : "")
      || personNameError(draft.parent, "Ім’я одного з батьків")
      || uaPhoneError(draft.phone) || uaPhoneError(draft.childPhone ?? "", false)
      || (!Number.isInteger(draft.age) || draft.age < 3 || draft.age > 25 ? "Вік дитини має бути від 3 до 25 років." : "");
    if (validation) { setError(validation); return; }
    const firstName = cleanSpaces(draft.firstName ?? "");
    const lastName = cleanSpaces(draft.lastName ?? "");
    setSaving(true); setError("");
    try {
      await onSave({ ...draft, firstName, lastName, child: [firstName, lastName].filter(Boolean).join(" "), parent: cleanSpaces(draft.parent), phone: formatUaPhone(normalizeUaPhone(draft.phone)!), childPhone: draft.childPhone?.trim() ? formatUaPhone(normalizeUaPhone(draft.childPhone)!) : undefined });
      onClose();
    } catch (err) { setError(err instanceof Error ? err.message : "Не вдалося зберегти дані. Спробуйте ще раз."); }
    finally { setSaving(false); }
  }}>
    <h3>Дані дитини та батьків</h3>
    <fieldset disabled={saving} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
      <div className="formTwo">
        <label>Ім’я дитини<input autoFocus required maxLength={120} value={draft.firstName ?? ""} onChange={e => change({ firstName: e.target.value })} /></label>
        <label>Прізвище дитини<input maxLength={120} value={draft.lastName ?? ""} onChange={e => change({ lastName: e.target.value })} /></label>
      </div>
      <div className="formTwo">
        <label>Вік<input required type="number" min={3} max={25} step={1} value={draft.age || ""} onChange={e => change({ age: Number(e.target.value) })} /></label>
        <label>Телефон дитини (необов’язково)<input type="tel" value={draft.childPhone ?? ""} onChange={e => change({ childPhone: e.target.value })} /></label>
      </div>
      <label>Ім’я одного з батьків / опікуна<input required maxLength={160} value={draft.parent} onChange={e => change({ parent: e.target.value })} /></label>
      <label>Телефон батьків<input required type="tel" value={draft.phone} onChange={e => change({ phone: e.target.value })} /></label>
      {error && <p role="alert">{error}</p>}
      <button className="primary full" type="submit">{saving ? "Зберігаємо…" : "Зберегти зміни"}</button>
      <button className="search full" type="button" onClick={onClose}>Скасувати</button>
    </fieldset>
  </form>;
}

type StudentDrawerProps = {
  personalSchedule?: React.ReactNode;
  student: Lead | null;
  currentGroup: GroupItem | undefined;
  studentState: StudentLifecycleLabel;
  session: Session | null;
  onSaveDetails: (student: Lead) => Promise<void>;
  canManageStudents: boolean;
  canDeleteStudents: boolean;
  transferGroupId: EntityId | null;
  groups: GroupItem[];
  deleting: boolean;
  apiEnabled: boolean;
  auditEvents: ApiAuditEvent[];
  historyLoading: boolean;
  onClose: () => void;
  onLifecycleChange: (state: StudentLifecycleLabel) => void;
  onTransferGroupChange: (groupId: EntityId | null) => void;
  onTransfer: () => void;
  onReturnToWaiting: () => void;
  returningToWaiting: boolean;
  onDelete: () => void;
  auditEventLabel: (type: string) => string;
  auditEventDetail: (event: ApiAuditEvent) => string;
};

export function StudentDrawer({
  personalSchedule,
  student,
  currentGroup,
  studentState,
  canManageStudents,
  onSaveDetails,
  session,
  canDeleteStudents,
  transferGroupId,
  groups,
  deleting,
  apiEnabled,
  auditEvents,
  historyLoading,
  onClose,
  onLifecycleChange,
  onTransferGroupChange,
  onTransfer,
  onReturnToWaiting,
  returningToWaiting,
  onDelete,
  auditEventLabel,
  auditEventDetail,
}: StudentDrawerProps) {
  const [editing, setEditing] = useState(false);
  if (!student) return null;

  return <div className="drawerBackdrop" onClick={onClose}>
    <DialogSurface as="aside" aria-label="Картка учня" className="drawer studentDrawer" onClick={(e) => e.stopPropagation()} data-testid="student-drawer">
      <button type="button" className="drawerClose" aria-label="Закрити" onClick={onClose}><UiIcon name="x" /></button>
      <p className="eyebrow">Картка учня</p>
      <div className="studentHero">
        <span>{student.child[0]}</span>
        <div><div style={{ display: "flex", alignItems: "center", gap: 8 }}><h2>{student.child}</h2>{canManageStudents && <button className="leadEditIcon" type="button" aria-label="Редагувати дані дитини та батьків" title="Редагувати дані дитини та батьків" onClick={() => setEditing(true)}><UiIcon name="edit" size={16} /></button>}</div><p>{student.age} років · {student.status === "Очікує групу" ? "Очікує групу" : studentState}</p></div>
      </div>
      <div className="studentInfoGrid">
        <div><span>Групи</span><b>{groups.filter(g=>g.members.includes(student.id)).map(g=>g.name).join(", ") || currentGroup?.name || "Без групи"}</b></div>
        <div><span>Локація</span><b>{currentGroup?.location ?? "Без локації"}</b></div>
      </div>
      <div className="contactCard"><span>Контакт</span><b>{student.parent}</b><a href={"tel:" + student.phone.replace(/\s/g, "")}>{student.phone}</a></div>

      {canManageStudents && editing && <StudentDetailsEditor key={student.id} student={student} onSave={onSaveDetails} onClose={() => setEditing(false)} />}

      {canManageStudents && !editing && <>
        {personalSchedule}
        <details className="studentSection extraActions"><summary>Змінити статус учня</summary>

          <select
            className="transferSelect"
            aria-label="Статус учня"
            value={student.status === "Очікує групу" ? "waiting_for_group" : studentState}
            disabled={returningToWaiting}
            onChange={(event) => {
              const value = event.target.value;
              if (value === "return_to_work") {
                onReturnToWaiting();
                return;
              }
              if (value === "waiting_for_group") return;
              onLifecycleChange(value as StudentLifecycleLabel);
            }}
          >
            <option value="Активний">Активний</option>
            <option value="Пауза">Пауза</option>
            <option value="Архів">Архів</option>
            {student.status === "Очікує групу" && <option value="waiting_for_group">Очікує групу</option>}
            <option value="return_to_work">Повернути в роботу</option>
          </select>
          <small>«Повернути в роботу» переводить учня в очікування групи та прибирає з бази зарахованих.</small>
        </details>

        {!personalSchedule && <div className="studentSection">
          <h3>{currentGroup ? "Перевести в іншу групу" : "Додати до групи"}</h3>
          <select className="transferSelect" value={transferGroupId ?? ""} onChange={(e) => onTransferGroupChange(e.target.value || null)}>
            <option value="">Оберіть групу</option>
            {groups.map((group) => <option value={group.id} key={group.id}>{group.name} · {group.members.length}/{group.capacity}</option>)}
          </select>
          <button className="primary full" disabled={transferGroupId === null || transferGroupId === currentGroup?.id} onClick={onTransfer}>{currentGroup ? "Перевести учня" : "Додати учня до групи"}</button>
        </div>}
      </>}


      <StudentComments key={student.id} student={student} session={session} apiEnabled={apiEnabled} />

      {apiEnabled
        ? <AuditHistory title="Історія учня" events={auditEvents} loading={historyLoading} labelForEvent={auditEventLabel} detailForEvent={auditEventDetail} />
        : <div className="history">
          <h3>Історія учня</h3>
          <div><i></i><p><b>Пробне заняття</b><span>{student.recommendedLevel ?? "Рівень не вказано"}</span></p></div>
          <div><i></i><p><b>Зараховано</b><span>{currentGroup?.name ?? "Групу не вказано"}</span></p></div>
        </div>}
      {canDeleteStudents && !editing && <details className="extraActions">
        <summary>Додаткові дії</summary>
        <button className="subtleDangerAction" type="button" disabled={deleting} onClick={onDelete}>
          {deleting ? "Видаляємо…" : "Видалити учня"}
        </button>
      </details>}
    </DialogSurface>
  </div>;
}
