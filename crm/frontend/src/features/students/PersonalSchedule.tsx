import { tariffTitle } from "../billing/BillingControl";
import { UiIcon } from "../../components/UiIcon";
import { useEffect, useState } from "react";
import { apiGet, apiPost, apiPut, apiDelete, type Session } from "../../api";
import "./personal-schedule.css";

type Slot = {
  id: string; group: string; name: string; weekday: number; time: string;
  minutes: number; location: string | null; free: number; level: number;
  age_ok: boolean; avoid: boolean; starts_on: string | null;
};
type Visit = {
  id: string; name: string; start: string; minutes: number; free: number;
  location: string | null; booked: boolean; exception: boolean; locked: boolean; source: string | null;
};
type Options = {
  today: string; selected: string[]; slots: Slot[]; visits: Visit[];
  mode: "weekly" | "flexible" | null; frequency: number | null;
  plans: { id: string; name: string; count: number }[]; plan_id: string | null;
  suggestions: string[][]; singles: string[];
  history: { day: string; mode: string; slots: Slot[] }[];
};
type Props = {
  session: Session; studentId: string; enrolling?: boolean;
  saved: () => Promise<void>; charge?: (id: string) => void;
};
const days = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Нд"];
const when = (s: Slot) => days[s.weekday] + " " + s.time;
const dayLabel = (day: string) => day.slice(0,10).split("-").reverse().join(".");
const visitLabel = (v: Visit) => dayLabel(v.start) + " · " + v.start.slice(11,16) + " · " + v.name;
const errorText = (e: unknown) => e instanceof Error ? e.message : "Не вдалося оновити графік";

export function PersonalSchedule({ session, studentId, enrolling, saved, charge }: Props) {
  const root = "/students/" + studentId;
  const [data, setData] = useState<Options>();
  const [date, setDate] = useState("");
  const [tab, setTab] = useState(enrolling ? "edit" : "list");
  const [frequency, count] = useState(2);
  const [flexible, flex] = useState(false);
  const [selected, choose] = useState<string[]>([]);
  const [plan, setPlan] = useState("");
  const [source, setSource] = useState("");
  const [target, setTarget] = useState("");
  const [filter, setFilter] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [revision, refresh] = useState(0);
  const [error, fail] = useState("");
  const [notice, announce] = useState("");

  useEffect(() => {
    let valid = true;
    setLoading(true);
    fail("");
    apiGet<Options>(root + "/schedule-options" + (date ? "?effective_on=" + date : ""), session)
      .then(result => {
        if (!valid) return;
        setData(result);
        choose(result.selected);
        count(result.frequency ?? (result.selected.length === 1 ? 1 : 2));
        flex(result.mode === "flexible");
        setPlan(result.plan_id ?? (result.plans.length === 1 ? result.plans[0].id : ""));
      }).catch(e => { if (valid) { setData(undefined); fail(errorText(e)); } })
      .finally(() => { if (valid) setLoading(false); });
    return () => { valid = false; };
  }, [root, session.organizationId, date, revision]);

  async function perform(operation: () => Promise<unknown>, message: string) {
    if (busy || loading) return;
    setBusy(true); fail(""); announce("");
    try {
      await operation();
      announce(message);
      setSource(""); setTarget(""); setFilter(""); setDate(""); setTab("list");
      refresh(v => v + 1);
      await saved();
    } catch (e) { fail(errorText(e)); }
    finally { setBusy(false); }
  }
  const upcoming = data?.visits.filter(v => v.booked && !v.locked) ?? [];
  const available = data?.visits.filter(v => !v.booked && !v.exception && v.free && (!filter || v.start.startsWith(filter))) ?? [];
  const slots = data?.slots ?? [];
  const picks = slots.filter(s => selected.includes(s.id));
  const combinations = frequency === 1 ? data?.singles.map(id => [id]) : data?.suggestions;
  const canSave = plan && (flexible || (selected.length === frequency && picks.length === frequency &&
    picks.every(s => s.free) && new Set(picks.map(s => s.weekday)).size === frequency));
  const tariff = <label>Тариф для всіх груп<select value={plan} onChange={e => setPlan(e.target.value)}>
    <option value="">Оберіть тариф</option>
    {data?.plans.map(p => <option key={p.id} value={p.id}>{tariffTitle(p.name)}</option>)}
  </select></label>;
  return <section className="personalSchedule" data-testid="personal-schedule">
    <div className="psHeading"><h3>{enrolling ? "Графік занять" : "Графік учня"}</h3>
      {!enrolling && tab !== "list" && <button type="button" className="link" disabled={busy}
        onClick={() => { setTab("list"); setDate(""); setTarget(""); setSource(""); fail(""); refresh(v=>v+1); }}><UiIcon name="back" size={16} /> Назад</button>}
    </div>
    {notice && <small role="status">{notice}</small>}
    {error && <div role="alert">{error} <button type="button" className="link" onClick={()=>refresh(v=>v+1)}>Оновити</button></div>}
    {loading && <small>Перевіряємо вільні місця…</small>}
    {data && <fieldset disabled={busy || loading}>
      {tab === "list" && <>
        <div className="psSummary">
          {data.mode === "flexible" ? <b>Гнучкий графік · {frequency} на тиждень</b> :
            picks.length ? picks.map(s => <div key={s.id}><b>{when(s)}</b> · {s.name}</div>) : <span>Постійних годин немає</span>}
          {data.history.filter(h=>h.day>data.today).map(h=><small key={h.day}>З {dayLabel(h.day)} · {h.mode==="flexible"?"Гнучкий графік":h.slots.map(when).join(", ")}</small>)}
          {data.plan_id && <small>{tariffTitle(data.plans.find(p=>p.id===data.plan_id)?.name ?? "")}</small>}
        </div>
        <div className="psActions">
          <button type="button" className="search" onClick={()=>{ setTab("edit"); announce(""); }}>Змінити постійний графік</button>
          <button type="button" className="primary" onClick={()=>{ setTab("book"); setSource(""); announce(""); }}>Разовий запис</button>
          {charge && data.plan_id && <button type="button" className="link" onClick={()=>charge(data.plan_id!)}>Поповнити</button>}
        </div>
        <b>Найближчі заняття</b>
        {!upcoming.length && <small>{data.mode === "flexible" ? "Спочатку запишіть учня на конкретне заняття." : "Запланованих занять немає"}</small>}
        <div className="psList">{upcoming.map(v=><div className="psVisit" key={v.id}>
          <span>{visitLabel(v)}{v.exception && <small>{v.source ? "Перенесено" : "Разовий запис"}</small>}</span>
          {v.exception ? <button type="button" className="link" onClick={()=>{
            if (window.confirm(v.source ? "Повернути заняття на початковий час?" : "Скасувати разовий запис?"))
              void perform(()=>apiDelete(root+"/bookings/"+v.id,session),"Запис оновлено");
          }}>{v.source ? "Повернути" : "Скасувати"}</button> :
            <button type="button" className="link" aria-label={"Перенести заняття "+visitLabel(v)}
              onClick={()=>{ setSource(v.id); setTab("book"); announce(""); }}>Перенести</button>}
        </div>)}</div>
        {!!data.history.length && <details><summary>Історія графіка</summary>{data.history.map(h=><p key={h.day}>
          {dayLabel(h.day)} · {h.mode==="flexible"?"Гнучкий":h.slots.map(s=>when(s)+" "+s.name).join(", ")}</p>)}</details>}
      </>}
      {tab==="edit" && <>
        <div className="psGrid"><label>Діє з<input type="date" min={data.today} value={date || data.today} onChange={e=>setDate(e.target.value)}/></label>
          <label>Частота<select value={frequency} onChange={e=>{count(+e.target.value);choose([]);}}>
            <option value="1">Раз на тиждень</option><option value="2">Двічі на тиждень</option>
          </select></label></div>
        {tariff}
        {data.plan_id && plan && data.plan_id !== plan && <small role="alert">Вибрано інший тариф. Перевірте залишок попереднього пакета. Його заняття не переносяться на новий тариф.</small>}
        <div className="psActions">{["Постійний","Гнучкий"].map((label,i)=><button key={label} type="button" className={flexible===!!i?"primary":"search"}
          aria-pressed={flexible===!!i} onClick={()=>flex(!!i)}>{label}</button>)}</div>
        {flexible ? <small>Вибирайте конкретні заняття щотижня через «Разовий запис». Постійне місце не резервується.</small> : <>
          {!!combinations?.length && <><b>Рекомендовані години</b><div className="psActions">{combinations.map(ids=>
            <button type="button" key={ids.join()} className="search" onClick={()=>choose(ids)}>
              {ids.map(id=>slots.find(s=>s.id===id)!).map(s=>when(s)+" · "+s.name).join(" + ")}
            </button>)}</div></>}
          <b>Вибрано {selected.length} з {frequency}</b>
          {selected.length >= 2 && <small>Зніміть позначку, щоб вибрати іншу годину.</small>}
          {!slots.length && <small>Додайте регулярні години у розкладі групи.</small>}
          <div className="psList">{slots.map(s=><label key={s.id} className="psSlot">
            <input type="checkbox" checked={selected.includes(s.id)} disabled={!selected.includes(s.id) && (!s.free || (frequency === 2 && selected.length >= 2))}
              onChange={e=>choose(e.target.checked ? (frequency===1?[s.id]:[...selected,s.id]) : selected.filter(id=>id!==s.id))}/>
            <span><b>{when(s)}</b> · {s.name}<small>{[s.location,s.minutes+" хв",s.starts_on && s.starts_on>(date||data.today)?"з "+dayLabel(s.starts_on):"",!s.age_ok?"Інша вікова група":"",s.avoid?"Небажаний час":"",s.level?"Пройдено тем · "+s.level:""].filter(Boolean).join(" · ")}</small></span>
            <small>{s.free ? s.free+" вільно" : "Місць немає"}</small>
          </label>)}</div>
          {picks.length===2 && picks[0].level!==picks[1].level && <small>Групи на різних етапах програми. Перевірте сумісність.</small>}
          {picks.length===2 && picks[0].weekday===picks[1].weekday && <small>Виберіть різні дні.</small>}
        </>}
        <small>{enrolling ? "Поповнити баланс можна після зарахування." : "З вибраної дати цей графік замінить попередній."}</small>
        <button className="primary" type="button" disabled={!canSave} onClick={()=>void perform(()=>apiPut(root+"/personal-schedule",{
          effective_on:date||data.today,mode:flexible?"flexible":"weekly",frequency,plan_id:plan,schedule_ids:flexible?[]:selected
        },session),"Графік збережено")}>{enrolling?"Зарахувати за графіком":"Зберегти графік"}</button>
      </>}
      {tab==="book" && <>
        <b>{source?"Перенести заняття":"Разовий запис"}</b>
        {source && <span>{upcoming.find(v=>v.id===source) && visitLabel(upcoming.find(v=>v.id===source)!)}</span>}
        {tariff}
        <label>Фільтр за датою<input type="date" min={data.today} value={filter} onChange={e=>{setFilter(e.target.value);setTarget("");}}/></label>
        <div className="psList">{available.map(v=><label key={v.id} className="psSlot">
          <input type="radio" name={"visit-"+studentId} checked={v.id===target} onChange={()=>setTarget(v.id)}/>
          <span>{visitLabel(v)}<small>{v.location} · {v.free} вільно</small></span>
        </label>)}</div>
        {!available.length && <small>На ці дати вільних занять немає.</small>}
        <small>Постійний графік не зміниться. Списання відбудеться за відміткою в журналі.</small>
        <button className="primary" type="button" disabled={!target||!plan} onClick={()=>void perform(()=>apiPost(root+"/bookings",
          {target_id:target,source_id:source||null,plan_id:plan},session),source?"Заняття перенесено":"Місце заброньовано")}>{source?"Перенести один раз":"Записати на заняття"}</button>
      </>}
    </fieldset>}
  </section>;
}
