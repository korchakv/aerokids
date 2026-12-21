import { DialogSurface } from "../../components/DialogSurface";
import { useState, type Dispatch, type SetStateAction } from "react";
import { AuditHistory } from "../../components/AuditHistory";
import { AvailabilityWindowEditor, DateTimeEditor, type AvailabilityWindowDraft } from "../../components/ScheduleEditors";
import { UiIcon } from "../../components/UiIcon";
import type { ApiAuditEvent, ApiLeadComment } from "../../api";
import { dateValue } from "../../utils/date";
import { formatUaPhone } from "../../utils/contact";
import { availabilityLabel } from "./availability";
import {
  leadActionMeta,
  leadIsDeferred,
  leadPrimaryActionLabel,
  leadSourceLabel,
  type EntityId,
  type Lead,
  type LeadKanbanColumnId,
} from "./model";
import type { GroupItem } from "../groups/types";
import type { LocationDemo } from "../locations/types";
import type { LessonItem } from "../teaching/model";

type Setter<T> = Dispatch<SetStateAction<T>>;

const leadCommentKinds = {
  registration: { label: "Реєстрація", icon: "student", className: "registration" },
  repeat_intake: { label: "Повторне звернення", icon: "plus", className: "repeat" },
  call: { label: "Після дзвінка", icon: "phone", className: "call" },
  trial: { label: "Пробне", icon: "calendar", className: "trial" },
  note: { label: "Коментар", icon: "leads", className: "note" },
} as const;

function leadCommentKind(kind: ApiLeadComment["kind"]) {
  return leadCommentKinds[kind] ?? leadCommentKinds.note;
}
type MaybePromise = void | Promise<void>;

export type LeadDrawerProps = {
  selected: Lead;
  selectedMissingDetails: string[];
  canManageLeads: boolean;
  canDeleteStudents: boolean;
  apiEnabled: boolean;
  leadEditing: boolean;
  leadEditFirstName: string;
  leadEditLastName: string;
  leadEditAge: number;
  leadEditChildPhone: string;
  leadEditContactName: string;
  leadEditPhone: string;
  leadEditSource: string;
  leadEditSaving: boolean;
  preferenceMode: boolean;
  preferenceLocationId: EntityId | "";
  preferenceSchoolShift: "first" | "second" | "other" | "";
  availabilityWindows: AvailabilityWindowDraft[];
  preferenceSaving: boolean;
  activeLocations: LocationDemo[];
  trialMode: "schedule" | "complete" | null;
  trialAt: string;
  trialLessonSessionId: EntityId | "";
  lessons: LessonItem[];
  onTrialAtChange: (value: string) => void;
  onTrialLessonSessionChange: (value: EntityId | "") => void;
  trialLocationId: EntityId | "";
  teacherNotes: string;
  leadProcedureTarget: LeadKanbanColumnId | null;
  personalSchedule?: React.ReactNode;
  leadEnrollmentOpen: boolean;
  postTrialMode: "thinking" | "defer" | "close" | null;
  followUpAt: string;
  deferAt: string;
  deferReason: string;
  deferNote: string;
  closeKind: "declined" | "no_response" | "not_relevant";
  closeReason: string;
  closeNote: string;
  leadEnrollmentGroupId: EntityId | "";
  leadEnrollmentSaving: boolean;
  groups: GroupItem[];
  locations: LocationDemo[];
  leadActionsOpen: boolean;
  leadDeleteSaving: boolean;
  entityEvents: ApiAuditEvent[];
  leadComments: ApiLeadComment[];
  leadCommentsLoading: boolean;
  leadCommentSaving: boolean;
  historyLoading: boolean;
  saveLeadComment: (body: string, commentId?: string) => Promise<void>;
  setSelectedId: Setter<EntityId | null>;
  setLeadEditing: Setter<boolean>;
  setLeadActionsOpen: Setter<boolean>;
  setLeadEditFirstName: Setter<string>;
  setLeadEditLastName: Setter<string>;
  setLeadEditAge: Setter<number>;
  setLeadEditChildPhone: Setter<string>;
  setLeadEditContactName: Setter<string>;
  setLeadEditPhone: Setter<string>;
  setLeadEditSource: Setter<string>;
  setPreferenceMode: Setter<boolean>;
  setPreferenceLocationId: Setter<EntityId | "">;
  setPreferenceSchoolShift: Setter<"first" | "second" | "other" | "">;
  setAvailabilityWindows: Setter<AvailabilityWindowDraft[]>;
  setTrialMode: Setter<"schedule" | "complete" | null>;
  setTrialAt: Setter<string>;
  setTrialLocationId: Setter<EntityId | "">;
  setTrialLocation: Setter<string>;
  setTeacherNotes: Setter<string>;
  setLeadProcedureTarget: Setter<LeadKanbanColumnId | null>;
  setLeadEnrollmentOpen: Setter<boolean>;
  setPostTrialMode: Setter<"thinking" | "defer" | "close" | null>;
  setFollowUpAt: Setter<string>;
  setDeferAt: Setter<string>;
  setDeferReason: Setter<string>;
  setDeferNote: Setter<string>;
  setCloseKind: Setter<"declined" | "no_response" | "not_relevant">;
  setCloseReason: Setter<string>;
  setCloseNote: Setter<string>;
  setLeadEnrollmentGroupId: Setter<EntityId | "">;
  setWorkspaceError: Setter<string>;
  beginLeadEdit: () => MaybePromise;
  saveLeadDetails: () => MaybePromise;
  reopenLead: () => MaybePromise;
  saveStudentPreferences: () => MaybePromise;
  scheduleTrial: () => MaybePromise;
  completeTrial: (result: "completed" | "no_show" | "cancelled") => MaybePromise;
  saveLeadOutcome: (crmStatus: "contacted" | "trial_completed" | "waiting_for_group" | "declined" | "no_response" | "not_relevant", options?: { nextContactAt?: string; closeReason?: string; closeNote?: string }) => MaybePromise;
  openGroupCreation: (context: "groups" | "candidates" | "lead") => MaybePromise;
  enrollLeadDirectly: () => MaybePromise;
  enrollLeadWithoutGroup: () => MaybePromise;
  saveThinkingFollowUp: () => MaybePromise;
  setDeferredMonths: (months: number) => MaybePromise;
  saveDeferredLead: () => MaybePromise;
  resumeDeferredLead: () => MaybePromise;
  closeLead: () => MaybePromise;
  beginLeadDefer: () => MaybePromise;
  beginLeadClose: (kind?: "declined" | "no_response" | "not_relevant") => MaybePromise;
  handleLeadPrimaryAction: () => MaybePromise;
  beginTrialScheduling: () => MaybePromise;
  beginTrialResult: () => MaybePromise;
  beginLeadFollowUp: () => MaybePromise;
  beginLeadEnrollment: () => MaybePromise;
  deleteSelectedLead: () => MaybePromise;
  deferReasonLabel: (reason: string | null | undefined) => string;
  closeReasonLabel: (reason: string | null | undefined) => string;
  auditEventLabel: (type: string) => string;
  auditEventDetail: (event: ApiAuditEvent) => string;
};

export function LeadDrawer(props: LeadDrawerProps) {
  const {
    selected,
    selectedMissingDetails,
    canManageLeads,
    canDeleteStudents,
    apiEnabled,
    leadEditing,
    leadEditFirstName,
    leadEditLastName,
    leadEditAge,
    leadEditChildPhone,
    leadEditContactName,
    leadEditPhone,
    leadEditSource,
    leadEditSaving,
    preferenceMode,
    preferenceLocationId,
    preferenceSchoolShift,
    availabilityWindows,
    preferenceSaving,
    activeLocations,
    trialMode,
    trialAt,
    trialLessonSessionId,
    lessons,
    onTrialAtChange,
    onTrialLessonSessionChange,
    trialLocationId,
    teacherNotes,
    leadProcedureTarget,
    leadEnrollmentOpen,
    postTrialMode,
    followUpAt,
    deferAt,
    deferReason,
    deferNote,
    closeKind,
    closeReason,
    closeNote,
    leadEnrollmentGroupId,
    leadEnrollmentSaving,
    groups,
    locations,
    leadActionsOpen,
    leadDeleteSaving,
    entityEvents,
    leadComments,
    leadCommentsLoading,
    leadCommentSaving,
    historyLoading,
    saveLeadComment,
    setSelectedId,
    setLeadEditing,
    setLeadActionsOpen,
    setLeadEditFirstName,
    setLeadEditLastName,
    setLeadEditAge,
    setLeadEditChildPhone,
    setLeadEditContactName,
    setLeadEditPhone,
    setLeadEditSource,
    setPreferenceMode,
    setPreferenceLocationId,
    setPreferenceSchoolShift,
    setAvailabilityWindows,
    setTrialMode,
    setTrialAt,
    setTrialLocationId,
    setTrialLocation,
    setTeacherNotes,
    setLeadProcedureTarget,
    setLeadEnrollmentOpen,
    setPostTrialMode,
    setFollowUpAt,
    setDeferAt,
    setDeferReason,
    setDeferNote,
    setCloseKind,
    setCloseReason,
    setCloseNote,
    setLeadEnrollmentGroupId,
    setWorkspaceError,
    beginLeadEdit,
    saveLeadDetails,
    reopenLead,
    saveStudentPreferences,
    scheduleTrial,
    completeTrial,
    saveLeadOutcome,
    openGroupCreation,
    enrollLeadDirectly,
    enrollLeadWithoutGroup,
    saveThinkingFollowUp,
    setDeferredMonths,
    saveDeferredLead,
    resumeDeferredLead,
    closeLead,
    beginLeadDefer,
    beginLeadClose,
    handleLeadPrimaryAction,
    beginTrialScheduling,
    beginTrialResult,
    beginLeadFollowUp,
    beginLeadEnrollment,
    deleteSelectedLead,
    deferReasonLabel,
    closeReasonLabel,
    auditEventLabel,
    auditEventDetail
  } = props;
  const [enrollmentType, setEnrollmentType] = useState("schedule");
  const inWorkflow = Boolean(leadEditing || preferenceMode || trialMode || postTrialMode || leadEnrollmentOpen);
  const [newComment, setNewComment] = useState("");
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editingCommentBody, setEditingCommentBody] = useState("");
  const [commentError, setCommentError] = useState("");

  const addComment = async () => {
    if (!newComment.trim()) return;
    try {
      await saveLeadComment(newComment);
      setNewComment("");
      setCommentError("");
    } catch {
      setCommentError("Не вдалося зберегти коментар. Спробуйте ще раз.");
    }
  };
  const updateComment = async (id: string) => {
    if (!editingCommentBody.trim()) return;
    try {
      await saveLeadComment(editingCommentBody, id);
      setEditingCommentId(null);
      setCommentError("");
    } catch {
      setCommentError("Не вдалося оновити коментар. Спробуйте ще раз.");
    }
  };

  return <div className="drawerBackdrop leadDrawerBackdrop" onClick={() => { setSelectedId(null); setLeadEditing(false); setLeadActionsOpen(false); setLeadEnrollmentOpen(false); }}>
        <DialogSurface as="aside" aria-label="Картка заявки" className="drawer leadDrawer" data-testid="lead-drawer" onClick={(e) => e.stopPropagation()}>
          <button className="drawerClose" aria-label="Закрити картку заявки" onClick={() => { setSelectedId(null); setLeadEditing(false); setLeadActionsOpen(false); setLeadEnrollmentOpen(false); }}><UiIcon name="x" /></button>
          <p className="eyebrow">Картка заявки</p>
          <div className="leadDrawerTitleRow">
            <div className="leadDrawerIdentity">
              <div className="leadDrawerNameBlock">
                <h2>{selected.child}</h2>
                <p className="leadDrawerMeta"><span>{selected.age} років</span><i aria-hidden="true">·</i><span>{leadSourceLabel(selected.source)}</span></p>
              </div>
              {canManageLeads && !inWorkflow && <button className="leadEditIcon" type="button" aria-label="Редагувати заявку" title="Редагувати заявку" onClick={beginLeadEdit}><UiIcon name="edit" size={14} /></button>}
            </div>
          </div>
          {leadEditing && <div className="leadEditPanel">
            <div className="leadEditPanelHead">
              <div><b>Редагування заявки</b><small>Основні дані дитини та контакт.</small></div>

            </div>
            <div className="formTwo">
              <label>Ім’я дитини<input autoFocus value={leadEditFirstName} onChange={(e) => setLeadEditFirstName(e.target.value)} /></label>
              <label>Прізвище дитини <small>(необов’язково)</small><input value={leadEditLastName} onChange={(e) => setLeadEditLastName(e.target.value)} /></label>
            </div>
            <div className="formTwo">
              <label>Вік<input type="number" min={3} max={25} value={leadEditAge} onChange={(e) => setLeadEditAge(Number(e.target.value))} /></label>
              <label>Телефон дитини <small>(необов’язково)</small><input inputMode="tel" value={leadEditChildPhone} onChange={(e) => setLeadEditChildPhone(e.target.value)} placeholder="+380…" /></label>
            </div>
            <label>Відповідальна особа<input value={leadEditContactName} onChange={(e) => setLeadEditContactName(e.target.value)} /></label>
            <label>Телефон<input inputMode="tel" value={leadEditPhone} onChange={(e) => setLeadEditPhone(e.target.value)} placeholder="+380…" /></label>
            <label>Джерело<select value={leadEditSource} onChange={(e) => setLeadEditSource(e.target.value)}>
              <option value="phone">Телефон</option>
              <option value="website">Сайт</option>
              <option value="instagram">Instagram</option>
              <option value="recommendation">Рекомендація</option>
              <option value="walk-in">Зайшли особисто</option>
              <option value="facebook">Facebook</option>
              <option value="tiktok">TikTok</option>
              <option value="google">Google</option>
              <option value="maps">Google Maps</option>
              <option value="other">Інше</option>
            </select></label>
            <div className="leadEditActions">
              <button className="search" type="button" disabled={leadEditSaving} onClick={() => setLeadEditing(false)}>Скасувати</button>
              <button className="primary" type="button" disabled={leadEditSaving || !leadEditFirstName.trim() || !leadEditContactName.trim() || !leadEditPhone.trim()} onClick={saveLeadDetails}>{leadEditSaving ? "Зберігаємо…" : "Зберегти зміни"}</button>
            </div>
          </div>}
          {!leadEditing && <div className="contactCard"><span>Контакт</span><b>{selected.parent}</b><a href={"tel:" + selected.phone.replace(/\s/g, "")}>{selected.phone}</a></div>}
          {!inWorkflow && canManageLeads && selected.status === "Зв'язались" && !["cancelled","no_show"].includes(selected.trialResult ?? "") &&
            <button type="button" className="primary full desktopLeadStep" onClick={beginTrialScheduling}>Записати на пробне</button>}
          {!inWorkflow && canManageLeads && !["no_show","cancelled"].includes(selected.trialResult ?? "") && (selected.status === "Нова" || selected.status === "Пробне заплановано") &&
            <button type="button" className="primary full desktopLeadStep" onClick={handleLeadPrimaryAction}>{leadPrimaryActionLabel(selected)}</button>}
          {selected.status === "Пробне заплановано" && selected.trialResult === "scheduled" && selected.trialAt && trialMode !== "schedule" && <div className="trialSummary">
            <div className="trialSummaryHeader"><span>Коли і де</span>{!inWorkflow && canManageLeads && <button type="button" className="leadEditIcon" aria-label="Змінити дату, час і локацію пробного" title="Редагувати запис на пробне" onClick={beginTrialScheduling}><UiIcon name="edit" size={14} /></button>}</div>
            <b>{new Date(selected.trialAt).toLocaleString("uk-UA", { weekday: "long", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).replace(/^./, (character) => character.toLocaleUpperCase("uk-UA"))}</b>
            <small>{selected.trialLocation ?? "Локацію не вказано"}</small>
            {selected.trialLessonSessionId && <small>Разом із заняттям групи «{groups.find((group) => group.id === lessons.find((lesson) => lesson.id === selected.trialLessonSessionId)?.groupId)?.name ?? "група"}»</small>}
          </div>}
          {!inWorkflow && selected.trialResult === "no_show" && !["Відмовились","Не відповідає","Неактуально"].includes(selected.status) && <div className="resultCard noShowCard">
            <span>Не прийшли на пробне</span>
            <b>Потрібен повторний контакт</b>
            {selected.teacherNotes && <p>{selected.teacherNotes}</p>}

            {canManageLeads && <button type="button" className="inlineEditLink" onClick={beginTrialResult}>Змінити причину неявки</button>}
            <div className="postTrialActions">
              <button className="primary desktopLeadStep" onClick={beginTrialScheduling}>Перезаписати пробне</button>
              <button className="search" onClick={beginLeadFollowUp}>Передзвонити пізніше</button>
              <button className="search" onClick={() => beginLeadClose("no_response")}>Закрити заявку</button>
            </div>
          </div>}
          {trialMode === "complete" && <div id="lead-trial-result-workflow" className="workflowBox leadWorkflowBox">
            <div className="workflowHead"><h3>{leadProcedureTarget === "no_show" ? "Зафіксувати пропущене пробне" : "Результат пробного"}</h3><button type="button" aria-label="Закрити форму результату" onClick={() => { setTrialMode(null); setLeadProcedureTarget(null); }}><UiIcon name="x" /></button></div>
            {!selected.trialId && <><DateTimeEditor label="Коли було пробне" value={trialAt} onChange={setTrialAt} />{activeLocations.length === 1 ? <label>Локація<div className="singleLocationField">{activeLocations[0].name}</div></label> : <label>Локація<select value={trialLocationId} onChange={(e) => setTrialLocationId(e.target.value)}><option value="">Без локації</option>{activeLocations.map((location) => <option value={location.id} key={location.id}>{location.name}</option>)}</select></label>}</>}
            <label>{leadProcedureTarget === "no_show" ? "Причина пропуску пробного" : "Коментар викладача"}<textarea value={teacherNotes} onChange={(e) => setTeacherNotes(e.target.value)} placeholder={leadProcedureTarget === "no_show" ? "Наприклад: дитина захворіла або не змогла приїхати" : "Що сподобалось, як дитина справилась"} /></label>
            {leadProcedureTarget === "no_show" && <small className="softPreferenceHint">Причина збережеться в історії коментарів.</small>}
            <div className="resultActions">{leadProcedureTarget === "no_show"
              ? <button type="button" className="primary" disabled={!teacherNotes.trim()} onClick={() => completeTrial("no_show")}>Зафіксувати неявку</button>
              : <><button type="button" className="primary" onClick={() => completeTrial("completed")}>Пробне пройдено</button><button type="button" className="search" onClick={() => { setTeacherNotes(""); setLeadProcedureTarget("no_show"); }}>Не прийшов</button><button type="button" className="search" onClick={() => completeTrial("cancelled")}>Скасували</button></>}
            </div>
          </div>}

          {trialMode === "schedule" && <div id="lead-trial-workflow" data-testid="lead-trial-workflow" className="workflowBox leadWorkflowBox">
            <div className="workflowHead"><h3>{selected.trialResult === "scheduled" ? "Редагувати запис на пробне" : "Запис на пробне"}</h3><button type="button" aria-label="Закрити форму запису" onClick={() => setTrialMode(null)}><UiIcon name="x" /></button></div>
            <DateTimeEditor label="Дата і час" value={trialAt} onChange={onTrialAtChange} />
            <label>До заняття групи <small>(необов’язково)</small><select value={trialLessonSessionId} onChange={(event) => onTrialLessonSessionChange(event.target.value)}>
              <option value="">Окреме пробне</option>
              {lessons.filter((lesson) => lesson.status === "scheduled" && new Date(lesson.startsAt).getTime() >= Date.now()).sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime()).map((lesson) => {
                const group = groups.find((item) => item.id === lesson.groupId);
                return <option value={lesson.id} key={lesson.id}>{new Date(lesson.startsAt).toLocaleString("uk-UA", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })} · {group?.name ?? "Група"}</option>;
              })}
            </select></label>
            <label>Локація<select disabled={Boolean(trialLessonSessionId)} value={trialLocationId} onChange={(e) => { setTrialLocationId(e.target.value); setTrialLocation(locations.find((location) => location.id === e.target.value)?.name ?? ""); }}>
              <option value="" disabled={Boolean(selected.trialLocationId)}>Без локації</option>
              {activeLocations.map((location) => <option value={location.id} key={location.id}>{location.name}</option>)}
            </select></label>
            {trialLessonSessionId && <small className="softPreferenceHint">Пробне буде відображатися в картці обраного заняття групи.</small>}
            <button className="primary full" onClick={scheduleTrial}>Підтвердити пробне</button>
          </div>}
          {!inWorkflow && selectedMissingDetails.length > 0 && <div className="leadCompletenessNotice">
            <div><span className="leadCompletenessIcon">!</span><p><b>Картку варто доповнити</b><small>Не заповнено: {selectedMissingDetails.join(", ")}.</small></p></div>
            {canManageLeads && <button type="button" onClick={beginLeadEdit}>Доповнити</button>}
          </div>}
          {selected.nextContactAt && (() => { const action = leadActionMeta(selected); const overdue = dateValue(selected.nextContactAt) < Date.now(); return <div className={"noteBox followUpBox actionReminder " + action.type + (overdue ? " overdue" : "")}><span className="actionReminderLabel"><i><UiIcon name={overdue ? "warning" : action.icon} size={15} /></i>{overdue ? "Прострочений контакт" : action.label}</span><p>{new Date(selected.nextContactAt).toLocaleString("uk-UA", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })}</p>{canManageLeads && <button type="button" className="inlineEditLink" onClick={beginLeadFollowUp}>Змінити нагадування</button>}</div>; })()}
          {["Відмовились","Не відповідає","Неактуально"].includes(selected.status) && <div className="noteBox closedLeadBox"><span>Заявку закрито</span><p><b>{selected.status}</b>{selected.closeReason ? " · " + closeReasonLabel(selected.closeReason) : ""}</p>{selected.closeNote && <p>{selected.closeNote}</p>}{canManageLeads && <button type="button" className="inlineEditLink" onClick={() => beginLeadClose()}>Редагувати причину та коментар</button>}<button className="search reopenLead" onClick={reopenLead}>Повернути в роботу</button></div>}
          {!inWorkflow && <>
          <section className="leadCommentHistory" aria-label="Історія коментарів">
            <header><b>Історія коментарів</b></header>
            {leadCommentsLoading ? <p className="leadCommentsEmpty">Завантажуємо історію…</p> : leadComments.length === 0 ? <p className="leadCommentsEmpty">Коментарів ще немає.</p> : <ol>
              {leadComments.slice().reverse().map((comment) => {
                const kind = leadCommentKind(comment.kind);
                return <li key={comment.id}>
                <div className={"leadCommentMeta leadCommentMeta-" + kind.className}><span className="leadCommentKind"><UiIcon name={kind.icon} size={13} />{kind.label}</span>{comment.author_name && <span className="leadCommentAuthor">{comment.author_name}</span>}<time dateTime={comment.created_at}>{new Date(comment.created_at).toLocaleString("uk-UA", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })}</time>{comment.updated_at !== comment.created_at && <small> · змінено</small>}</div>
                {editingCommentId === comment.id ? <div className="leadCommentEdit"><textarea autoFocus value={editingCommentBody} onChange={(event) => setEditingCommentBody(event.target.value)} maxLength={5000} /><div><button type="button" className="search" onClick={() => setEditingCommentId(null)}>Скасувати</button><button type="button" className="primary" disabled={leadCommentSaving || !editingCommentBody.trim()} onClick={() => void updateComment(comment.id)}>{leadCommentSaving ? "Зберігаємо…" : "Зберегти"}</button></div></div> : <div className="leadCommentBody"><p>{comment.body}</p>{canManageLeads && <button className="leadCommentEditButton" type="button" aria-label="Редагувати цей коментар" title="Редагувати цей коментар" onClick={() => { setEditingCommentId(comment.id); setEditingCommentBody(comment.body); }}><UiIcon name="edit" size={14} /></button>}</div>}
              </li>;
              })}
            </ol>}
            {canManageLeads && <div className="leadCommentAdd"><label htmlFor="lead-comment-new">Новий коментар</label><textarea id="lead-comment-new" value={newComment} onChange={(event) => setNewComment(event.target.value)} maxLength={5000} placeholder="Запишіть домовленість або нову інформацію…" /><button type="button" className="primary" disabled={leadCommentSaving || !newComment.trim()} onClick={() => void addComment()}>{leadCommentSaving ? "Зберігаємо…" : "Додати коментар"}</button></div>}
            {commentError && <p className="leadCommentError" role="alert">{commentError}</p>}
          </section>

          <div className="preferenceSummary">
            <div><span>Бажана локація</span><b>{selected.preferredLocationName ?? "Не вказано"}</b></div>
            <div><span>Бажаний час</span><b>{availabilityLabel(selected.availability ?? [])}</b></div>
            <div><span>Шкільна зміна</span><b>{preferenceSchoolShift === "first" ? "І зміна" : preferenceSchoolShift === "second" ? "ІІ зміна" : preferenceSchoolShift === "other" ? "Інше" : "Не вказано"}</b></div>
            <button className="search" onClick={() => setPreferenceMode((value) => !value)}>Змінити побажання</button>
          </div>

          </>}
          {preferenceMode && <div className="workflowBox">
            <div className="workflowHead"><h3>Побажання щодо графіка</h3><button type="button" aria-label="Закрити форму" onClick={() => setPreferenceMode(false)}><UiIcon name="x" /></button></div>
            <p className="softPreferenceHint">Дні з однаковим часом можна обрати разом.</p>
            <label>Шкільна зміна<select value={preferenceSchoolShift} onChange={(event) => setPreferenceSchoolShift(event.target.value as "first" | "second" | "other" | "")}><option value="">Не вказано</option><option value="first">І зміна</option><option value="second">ІІ зміна</option><option value="other">Інше</option></select></label>
            {activeLocations.length === 1
              ? <label>Бажана локація<div className="singleLocationField">{activeLocations[0].name}</div></label>
              : <label>Бажана локація<select value={preferenceLocationId} onChange={(e) => setPreferenceLocationId(e.target.value)}>
                  <option value="">Не має значення</option>
                  {activeLocations.map((location) => <option value={location.id} key={location.id}>{location.name}</option>)}
                </select></label>}
            <AvailabilityWindowEditor value={availabilityWindows} onChange={setAvailabilityWindows} />
            <button className="primary full" disabled={preferenceSaving || availabilityWindows.some((x) => x.weekdays.length === 0 || x.end_time <= x.start_time)} onClick={saveStudentPreferences}>{preferenceSaving ? "Зберігаємо…" : "Зберегти побажання"}</button>
          </div>}

          {!inWorkflow && selected.trialResult === "completed" && <div className="resultCard postTrialCard">
            <span>Пробне пройдено</span>
            {selected.teacherNotes && <p>{selected.teacherNotes}</p>}
            {canManageLeads && <button type="button" className="inlineEditLink" onClick={beginTrialResult}>Редагувати результат пробного</button>}
            {selected.status === "Після пробного" && canManageLeads && <>

              <div className="postTrialActions desktopLeadStep">
                <button className="primary" onClick={() => saveLeadOutcome("waiting_for_group")}>Готові навчатися</button>
                <button className="search" onClick={beginLeadFollowUp}>Ще думають</button>
                <button className="search dangerSoft" onClick={() => beginLeadClose("declined")}>Не хочуть продовжувати</button>
              </div>
            </>}
            {selected.status === "Очікує групу" && <><small className="desktopLeadStep">Готові навчатися · можна зарахувати в групу або без групи.</small>{canManageLeads && <button type="button" className="primary full desktopLeadStep" onClick={beginLeadEnrollment}>Зарахувати учня</button>}</>}
          </div>}

          {leadEnrollmentOpen && <div id="lead-enrollment-workflow" data-testid="lead-enrollment-workflow" className="workflowBox leadWorkflowBox leadDirectEnrollmentStep">
            <div className="workflowHead"><h3>Зарахувати учня</h3><button type="button" aria-label="Закрити форму" onClick={() => { setLeadEnrollmentOpen(false); setEnrollmentType("schedule"); setLeadEnrollmentGroupId(""); }}><UiIcon name="x" /></button></div>
            <label>Спосіб зарахування
              <select value={props.personalSchedule ? enrollmentType : enrollmentType === "schedule" ? "group" : enrollmentType}
                onChange={e => { setEnrollmentType(e.target.value); setLeadEnrollmentGroupId(""); }}>
                {props.personalSchedule && <option value="schedule">Вибрати дні й години</option>}
                <option value="group">Усі заняття однієї групи</option>
                <option value="individual">Без групи</option>
              </select>
            </label>
            {enrollmentType === "schedule" && props.personalSchedule ? props.personalSchedule :
              enrollmentType === "individual" ?
                <button type="button" className="primary full" disabled={leadEnrollmentSaving} onClick={enrollLeadWithoutGroup}>
                  {leadEnrollmentSaving ? "Зараховуємо…" : "Зарахувати без групи"}
                </button> : <>
            <label>Група<select value={leadEnrollmentGroupId} onChange={(e) => setLeadEnrollmentGroupId(e.target.value)}>
              <option value="">Оберіть групу</option>
              {groups.filter((group) => group.members.length < group.capacity).map((group) => <option value={group.id} key={group.id}>{group.name} · {group.schedule} · {group.location} · вільно {group.capacity - group.members.length}</option>)}
            </select></label>
            <button className="search full createGroupInline" onClick={() => openGroupCreation("lead")}><UiIcon name="plus" size={16} /> Створити нову групу</button>
            {groups.length > 0 && groups.every((group) => group.members.length >= group.capacity) && <div className="emptyState compactEmpty">Немає груп із вільними місцями.</div>}
            <button className="primary full" disabled={!leadEnrollmentGroupId || leadEnrollmentSaving} onClick={enrollLeadDirectly}>{leadEnrollmentSaving ? "Зараховуємо…" : "Зарахувати в групу"}</button>
            </>}
          </div>}

          {!inWorkflow && selected.status === "Очікує групу" && !["completed","cancelled","no_show"].includes(selected.trialResult ?? "") && canManageLeads && <div className="resultCard waitingEnrollmentCard desktopLeadStep"><span>Очікує групу</span><b>Готові навчатися</b><small>Оберіть групу або зарахуйте без групи.</small><button type="button" className="primary full desktopLeadStep" onClick={beginLeadEnrollment}>Зарахувати учня</button></div>}

          {!inWorkflow && selected.trialResult === "cancelled" && !["Відмовились","Не відповідає","Неактуально"].includes(selected.status) && <div className="resultCard cancelledTrialCard">
            <span>Пробне скасовано</span>
            <b>Потрібно узгодити нову дату</b>
            {selected.teacherNotes && <p>{selected.teacherNotes}</p>}

            {canManageLeads && <button type="button" className="inlineEditLink" onClick={beginTrialResult}>Редагувати результат пробного</button>}
            <div className="postTrialActions">
              <button className="primary desktopLeadStep" onClick={beginTrialScheduling}>Перезаписати пробне</button>
              <button className="search" onClick={beginLeadFollowUp}>Передзвонити пізніше</button>
              <button className="search" onClick={() => beginLeadClose("declined")}>Закрити заявку</button>
            </div>
          </div>}

          {postTrialMode === "thinking" && <div id="lead-followup-workflow" className="workflowBox leadWorkflowBox">
            <div className="workflowHead"><h3>{selected.trialResult === "no_show" || selected.trialResult === "cancelled" ? "Передзвонити пізніше" : "Ще думають"}</h3><button type="button" aria-label="Закрити форму" onClick={() => setPostTrialMode(null)}><UiIcon name="x" /></button></div>
            <p className="softPreferenceHint">Залишаємо заявку в роботі й ставимо дату, коли треба зв’язатися з батьками знову.</p>
            <DateTimeEditor label="Наступний контакт" value={followUpAt} onChange={setFollowUpAt} />
            <button className="primary full" disabled={!followUpAt} onClick={saveThinkingFollowUp}>Зберегти нагадування</button>
          </div>}

          {postTrialMode === "defer" && <div id="lead-defer-workflow" className="workflowBox leadWorkflowBox deferWorkflowBox">
            <div className="workflowHead"><h3>Повернутись пізніше</h3><button type="button" aria-label="Закрити форму" onClick={() => setPostTrialMode(null)}><UiIcon name="x" /></button></div>
            <p className="softPreferenceHint">Заявка сховається з основного канбану. У потрібний день вона автоматично повернеться в активні дії.</p>
            <div className="deferQuickDates">
              <button className="search" type="button" onClick={() => setDeferredMonths(1)}>Через 1 місяць</button>
              <button className="search" type="button" onClick={() => setDeferredMonths(3)}>Через 3 місяці</button>
              <button className="search" type="button" onClick={() => setDeferredMonths(6)}>Через 6 місяців</button>
            </div>
            <DateTimeEditor label="Повернутись до заявки" value={deferAt} onChange={setDeferAt} />
            <label>Причина<select value={deferReason} onChange={(e) => setDeferReason(e.target.value)}>
              <option value="later">Зараз не можуть, хочуть пізніше</option>
              <option value="age">Ще замала дитина</option>
              <option value="schedule">Зараз не підходить графік</option>
              <option value="finance">Фінанси / тимчасово не готові</option>
              <option value="school">Навчання / завантаженість</option>
              <option value="move">Переїзд / тимчасово не в місті</option>
              <option value="other">Інше</option>
            </select></label>
            <label>Коментар<textarea value={deferNote} onChange={(e) => setDeferNote(e.target.value)} placeholder="Наприклад: написати після зимових канікул" /></label>
            <button className="primary full" disabled={!deferAt || !deferReason} onClick={saveDeferredLead}>{leadIsDeferred(selected) ? "Зберегти зміни" : "Відкласти заявку"}</button>
          </div>}

          {!inWorkflow && leadIsDeferred(selected) && <div className="deferredLeadNotice">
            <span>Повернутись пізніше</span>
            <b>{selected.deferredUntil ? new Date(selected.deferredUntil).toLocaleString("uk-UA", { day: "2-digit", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" }) : ""}</b>
            <small>{deferReasonLabel(selected.deferredReason)}{selected.deferredNote ? " · " + selected.deferredNote : ""}</small>
            {canManageLeads && <button className="inlineEditLink" type="button" onClick={beginLeadDefer}>Змінити дату й причину</button>}<button className="search" type="button" onClick={resumeDeferredLead}>Повернути в роботу зараз</button>
          </div>}

          {postTrialMode === "close" && <div id="lead-close-workflow" className="workflowBox leadWorkflowBox">
            <div className="workflowHead"><h3>Закрити заявку</h3><button type="button" aria-label="Закрити форму" onClick={() => setPostTrialMode(null)}><UiIcon name="x" /></button></div>
            <label>Результат<select value={closeKind} onChange={(e) => setCloseKind(e.target.value as typeof closeKind)}>
              <option value="declined">Відмовились</option>
              <option value="no_response">Не відповідає</option>
              <option value="not_relevant">Неактуально</option>
            </select></label>
            {closeKind === "declined" && <label>Причина<select value={closeReason} onChange={(e) => setCloseReason(e.target.value)}>
              <option value="price">Ціна</option>
              <option value="schedule">Не підходить графік</option>
              <option value="child_not_interested">Дитині не сподобалось / не цікаво</option>
              <option value="parents_changed_mind">Батьки передумали</option>
              <option value="location">Далеко / не підходить локація</option>
              <option value="other_club">Обрали інший гурток</option>
              <option value="other">Інше</option>
            </select></label>}
            <label>Коментар<textarea value={closeNote} onChange={(e) => setCloseNote(e.target.value)} placeholder="За потреби додайте коротке пояснення" /></label>
            <button className="primary full" onClick={closeLead}>{["Відмовились","Не відповідає","Неактуально"].includes(selected.status) ? "Зберегти зміни" : "Закрити заявку"}</button>
          </div>}

          {!["Відмовились","Не відповідає","Неактуально","Зарахований"].includes(selected.status) && canManageLeads && !inWorkflow && <div className="leadCancelBeforeHistory desktopLeadStep">
            {!leadIsDeferred(selected) && <button className="search deferLeadAction" onClick={beginLeadDefer}>Повернутись пізніше</button>}
            {!["no_show", "cancelled"].includes(selected.trialResult ?? "") && selected.status !== "Після пробного" &&
              <button className="search dangerSoft" onClick={() => beginLeadClose()}>Закрити заявку</button>}
          </div>}

          {!inWorkflow && canManageLeads && <div className="mobileLeadActionBar" aria-label="Дії із заявкою">
            <button className="primary mobileLeadPrimaryAction" onClick={handleLeadPrimaryAction}>

              <strong>{leadPrimaryActionLabel(selected)}</strong>
            </button>
            <button className="mobileLeadMoreAction" aria-label="Інші дії" onClick={() => { setLeadActionsOpen(true); }}><UiIcon name="more" /></button>
          </div>}

          {leadActionsOpen && <div className="mobileLeadSheetLayer">
            <DialogSurface as="section" className="mobileLeadSheet" role="dialog" aria-modal="true" aria-label="Дії із заявкою">
              <div className="mobileLeadSheetHead"><div><h3>{selected.child}</h3></div><button aria-label="Закрити меню дій" onClick={() => setLeadActionsOpen(false)}><UiIcon name="x" /></button></div>
              <div className="mobileLeadSheetActions">
                {selected.phone && <a className="mobileLeadSheetAction" href={"tel:" + selected.phone.replace(/\s/g, "")}><i><UiIcon name="phone" /></i><span><b>Подзвонити</b><small>{formatUaPhone(selected.phone)}</small></span></a>}
                {selected.status === "Пробне заплановано" && <><button className="mobileLeadSheetAction" onClick={beginTrialScheduling}><i><UiIcon name="calendar" /></i><span><b>Перенести пробне</b><small>Змінити дату, час або локацію</small></span></button></>}
                {selected.status === "Після пробного" && <><button className="mobileLeadSheetAction" onClick={() => { setLeadActionsOpen(false); void saveLeadOutcome("waiting_for_group"); }}><i><UiIcon name="check" /></i><span><b>Готові навчатися</b><small>Перемістити в «Очікує групу»</small></span></button><button className="mobileLeadSheetAction" onClick={beginLeadFollowUp}><i><UiIcon name="phone" /></i><span><b>Ще думають</b><small>Запланувати наступний контакт</small></span></button></>}
                {!["Відмовились","Не відповідає","Неактуально","Зарахований"].includes(selected.status) && selected.status !== "Пробне заплановано" && selected.status !== "Після пробного" && <button className="mobileLeadSheetAction" onClick={beginLeadFollowUp}><i><UiIcon name="clock" /></i><span><b>Запланувати дзвінок</b><small>Поставити дату наступного контакту</small></span></button>}
                {!leadIsDeferred(selected) && !["Відмовились","Не відповідає","Неактуально","Зарахований"].includes(selected.status) && <button className="mobileLeadSheetAction" onClick={beginLeadDefer}><i><UiIcon name="clock" /></i><span><b>Повернутись пізніше</b><small>Сховати заявку до вибраної дати</small></span></button>}
                {leadIsDeferred(selected) && <button className="mobileLeadSheetAction" onClick={() => { setLeadActionsOpen(false); void resumeDeferredLead(); }}><i><UiIcon name="restore" /></i><span><b>Повернути в роботу зараз</b><small>Прибрати відкладене нагадування</small></span></button>}
                {!["Відмовились","Не відповідає","Неактуально","Зарахований"].includes(selected.status) && <button className="mobileLeadSheetAction danger" onClick={() => beginLeadClose()}><i><UiIcon name="x" /></i><span><b>Закрити заявку</b><small>Відмова, немає відповіді або неактуально</small></span></button>}
                {canDeleteStudents && <button className="mobileLeadSheetAction danger quietDelete" disabled={leadDeleteSaving} onClick={deleteSelectedLead}><i><UiIcon name="trash" /></i><span><b>{leadDeleteSaving ? "Видаляємо…" : "Видалити заявку"}</b><small>Тільки якщо створена помилково</small></span></button>}
              </div>
            </DialogSurface>
          </div>}

          {!inWorkflow && canDeleteStudents && <div className="recordDangerZone desktopLeadStep">
            <span>Службова дія</span>
            <button className="subtleDangerAction" type="button" disabled={leadDeleteSaving} onClick={deleteSelectedLead}>{leadDeleteSaving ? "Видаляємо…" : "Видалити заявку"}</button>
          </div>}
          {apiEnabled ? <AuditHistory title="Історія" events={entityEvents} loading={historyLoading} labelForEvent={auditEventLabel} detailForEvent={auditEventDetail} /> : <div className="history">
            <h3>Історія</h3>
            <div><i></i><p><b>Заявка створена</b><span>Джерело: {leadSourceLabel(selected.source)}</span></p></div>
            {selected.trialAt && <div><i></i><p><b>Пробне заплановано</b><span>{new Date(selected.trialAt).toLocaleString("uk-UA")}</span></p></div>}
            {!inWorkflow && selected.trialResult === "completed" && <div><i></i><p><b>Пробне пройдено</b></p></div>}
            {selected.status !== "Нова" && <div><i></i><p><b>Поточний статус</b><span>{selected.status}</span></p></div>}
          </div>}
        </DialogSurface>
      </div>;
}
