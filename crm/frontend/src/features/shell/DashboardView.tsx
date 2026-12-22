import { UiIcon } from "../../components/UiIcon";
import type { Control } from "../billing/BillingControl";

import type { GroupItem } from "../groups/types";
import { leadActionMeta, type EntityId, type Lead } from "../leads/model";
import type { LessonItem } from "../teaching/model";
import { formatUaPhone } from "../../utils/contact";
import { localDateInput } from "../../utils/date";

type DashboardViewProps = {
  groups: GroupItem[];
  leads: Lead[];

  todayLessons: LessonItem[];
  todayTrials: Lead[];
  dashboardLeadTasks: Lead[];
  dashboardPaymentTasks: Control["rows"];
  dashboardTaskCount: number;
  todayKey: string;
  canSeeSchedule: boolean;
  money: (value: number) => string;
  onOpenSchedule: () => void;
  onOpenLesson: (lessonId: EntityId) => void;
  onOpenGroup: (groupId: EntityId) => void;
  onOpenLead: (leadId: EntityId) => void;
  onOpenStudent: (studentId: EntityId) => void;
  onOpenPayment: (studentId: EntityId, paymentId?: EntityId) => void;
};

export function DashboardView({
  groups,
  leads,

  todayLessons,
  todayTrials,
  dashboardLeadTasks,

  dashboardPaymentTasks,
  dashboardTaskCount,
  todayKey,
  canSeeSchedule,
  money,
  onOpenSchedule,
  onOpenLesson,
  onOpenGroup,
  onOpenLead,
  onOpenStudent,
  onOpenPayment,
}: DashboardViewProps) {
  return <section className="todayDashboard">
    <div className="todayIntro">
      <div>
        <h2>{new Date().toLocaleDateString("uk-UA", { weekday: "long", day: "numeric", month: "long" })}</h2>
      </div>
      {dashboardTaskCount > 0 && <span className="todayTaskCount">{dashboardTaskCount} {dashboardTaskCount === 1 ? "дія" : dashboardTaskCount < 5 ? "дії" : "дій"}</span>}
    </div>

    {canSeeSchedule && <article className="panel todayLessonsPanel">
      <div className="todaySectionHead">
        <div><h2>Заняття сьогодні</h2></div>
        <button className="link" onClick={onOpenSchedule}>Розклад <UiIcon name="forward" size={15} /></button>
      </div>
      <div className="todayLessonList">
        {todayLessons.map((lesson) => {
          const group = groups.find((item) => item.id === lesson.groupId);
          return <div className="todayLessonRow" key={lesson.id}>
            <button className="todayLessonMain" onClick={() => onOpenLesson(lesson.id)}>
              <time>{new Date(lesson.startsAt).toLocaleTimeString("uk-UA", { hour: "2-digit", minute: "2-digit" })}</time>
              <span><b>{group?.name ?? "Заняття"}</b><small>{lesson.topic || "Тема не вказана"} · {lesson.duration} хв{group?.location ? " · " + group.location : ""}</small></span>
              <em>Журнал <UiIcon name="forward" size={15} /></em>
            </button>
            {group && <button className="todayGroupLink" onClick={() => onOpenGroup(group.id)}>Група</button>}
          </div>;
        })}
        {todayTrials.map((lead) => <button className="todayLessonRow todayTrialRow" key={"trial-" + lead.id} onClick={() => onOpenLead(lead.id)}>
          <span className="todayLessonMain">
            <time>{new Date(lead.trialAt!).toLocaleTimeString("uk-UA", { hour: "2-digit", minute: "2-digit" })}</time>
            <span><b>{lead.child} · пробне</b><small>{lead.parent}{lead.trialLocation ? " · " + lead.trialLocation : ""}</small></span>
            <em>Заявка <UiIcon name="forward" size={15} /></em>
          </span>
        </button>)}
        {todayLessons.length === 0 && todayTrials.length === 0 && <div className="todayEmpty">На сьогодні занять не заплановано.</div>}
      </div>
    </article>}

    <article className="panel todayActionsPanel">
      <div className="todaySectionHead">
        <div><h2>Завдання на сьогодні</h2></div>
      </div>
      <div className="todayActionList">
        {dashboardLeadTasks.map((lead) => {
          const kind = lead.status === "Нова"
            ? "Нова заявка"
            : lead.status === "Після пробного"
              ? "Після пробного"
              : lead.trialResult === "no_show"
                ? "Не прийшов на пробне"
                : lead.trialResult === "cancelled"
                  ? "Пробне скасовано"
                  : "Зв’язатися";
          const detail = lead.nextContactAt && localDateInput(new Date(lead.nextContactAt)) <= todayKey
            ? "Контакт запланований " + new Date(lead.nextContactAt).toLocaleString("uk-UA", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })
            : lead.parent + " · " + formatUaPhone(lead.phone);
          const meta = leadActionMeta(lead);
          return <button className="todayActionRow" key={"lead-" + lead.id} onClick={() => onOpenLead(lead.id)}>
            <span className={"todayActionType lead action-" + meta.type}><UiIcon name={meta.icon} size={15} /> {meta.label}</span>
            <span className="todayActionText"><b>{lead.child}, {lead.age} років</b><small>{kind} · {detail}</small></span>
            <span className="todayActionArrow"><UiIcon name="forward" /></span>
          </button>;
        })}
        {dashboardPaymentTasks.map(row => {
          const amount = row.invoices.reduce((sum, bill) => sum + bill.amount, 0);
          const urgent = (row.balance ?? 0) < 0 || row.invoices.some(i => i.due && i.due < todayKey);
          return <button className="todayActionRow" key={"billing-" + row.student_id}
            onClick={() => onOpenPayment(row.student_id, row.invoices[0]?.id)}>
            <span className={"todayActionType payment " + (urgent ? "urgent" : "")}>{urgent ? "Борг" : "Оплата"}</span>
            <span className="todayActionText"><b>{row.name}{amount > 0 && " · " + money(amount / 100)}</b>
              <small>{row.label}{row.due && " · " + row.due.split("-").reverse().join(".")}</small></span>
            <span className="todayActionArrow"><UiIcon name="forward" /></span>
          </button>;
        })}
        {dashboardTaskCount === 0 && <div className="todayEmpty done">На сьогодні завдань немає.</div>}
      </div>
    </article>
  </section>;
}
