import { UiIcon } from "../../components/UiIcon";
import { DialogSurface } from "../../components/DialogSurface";
import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import { parseLeadMessage } from "./parseLeadMessage";
import type { IntakeDuplicateMatch } from "../../api";
import { crmStatusLabel } from "../workspace/adapters";
import { formatUaPhone, normalizeUaPhone, personNameError, uaPhoneError } from "../../utils/contact";

type Setter<T> = Dispatch<SetStateAction<T>>;
type MaybePromise = void | Promise<void>;

export type LeadCreateDialogProps = {
  open: boolean;
  leadChildName: string;
  leadChildLastName: string;
  leadChildPhone: string;
  leadAge: number | "";
  leadContactName: string;
  leadPhone: string;
  leadSource: string;
  leadComment: string;
  duplicateChecking: boolean;
  duplicateMatches: IntakeDuplicateMatch[];
  setLeadChildName: Setter<string>;
  setLeadChildLastName: Setter<string>;
  setLeadChildPhone: Setter<string>;
  setLeadAge: Setter<number | "">;
  setLeadContactName: Setter<string>;
  setLeadPhone: Setter<string>;
  setLeadSource: Setter<string>;
  setLeadComment: Setter<string>;
  onClose: () => void;
  onOpenDuplicate: (match: IntakeDuplicateMatch) => void;
  onCreate: () => MaybePromise;
};

export function LeadCreateDialog({
  open,
  leadChildName,
  leadChildLastName,
  leadChildPhone,
  leadAge,
  leadContactName,
  leadPhone,
  leadSource,
  leadComment,
  duplicateChecking,
  duplicateMatches,
  setLeadChildName,
  setLeadChildLastName,
  setLeadChildPhone,
  setLeadAge,
  setLeadContactName,
  setLeadPhone,
  setLeadSource,
  setLeadComment,
  onClose,
  onOpenDuplicate,
  onCreate,
}: LeadCreateDialogProps) {
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [pasteNotice, setPasteNotice] = useState("");
  useEffect(() => {
    if (!open) {
      setMessage("");
      setPasteNotice("");
    }
  }, [open]);
  if (!open) return null;

  const fillFromMessage = () => {
    const parsed = parseLeadMessage(message);
    const filled = [];
    if (!leadChildName && !leadChildLastName && parsed.child) {
      const [first, ...last] = parsed.child.split(/\s+/);
      setLeadChildName(first);
      setLeadChildLastName(last.join(" "));
      filled.push("дитина");
    }
    if (!leadContactName && parsed.contact) {
      setLeadContactName(parsed.contact);
      filled.push("контакт");
    }
    if (!leadPhone && parsed.phone) {
      setLeadPhone(formatUaPhone(parsed.phone));
      filled.push("телефон");
    }
    if (parsed.age !== undefined && leadAge === "") {
      setLeadAge(parsed.age);
      filled.push("вік");
    }
    if (filled.length) setLeadSource("instagram");
    setPasteNotice([
      filled.length ? "Підставлено: " + filled.join(", ") + ". Перевірте поля." : "Немає однозначних даних для порожніх полів.",
      parsed.ambiguousPhone ? "У повідомленні є кілька номерів. Виберіть потрібний вручну." : "",
    ].filter(Boolean).join(" "));
  };
  const knownContacts = new Set(duplicateMatches.flatMap(match =>
    match.contact_name && match.contact_phone && normalizeUaPhone(match.contact_phone) === normalizeUaPhone(leadPhone)
      ? [match.contact_name] : [],
  ));
  const contactSuggestion = knownContacts.size === 1 ? [...knownContacts][0] : null;
  const likelyDuplicate = duplicateMatches.some((item) => item.likely_same_student);
  const invalid = Boolean(
    personNameError(leadChildName, "Ім’я дитини")
    || (leadChildLastName.trim() ? personNameError(leadChildLastName, "Прізвище дитини") : "")
    || uaPhoneError(leadChildPhone, false)
    || personNameError(leadContactName, "Відповідальна особа")
    || uaPhoneError(leadPhone)
    || (leadAge !== "" && (!Number.isInteger(leadAge) || leadAge < 3 || leadAge > 25))
  );

  return <div className="modalBackdrop">
    <DialogSurface aria-label="Нова заявка" className="groupModal leadCreateModal" data-testid="lead-create-dialog" onClick={(event) => event.stopPropagation()}>
      <button className="drawerClose" aria-label="Закрити нову заявку" onClick={onClose}><UiIcon name="x" /></button>
      <h2>Нова заявка</h2>
      <label>Телефон відповідального *<input autoFocus type="tel" inputMode="tel" autoComplete="tel" maxLength={19} className={leadPhone && uaPhoneError(leadPhone) ? "inputInvalid" : ""} value={leadPhone} onChange={(event) => setLeadPhone(event.target.value)} onBlur={() => { if (normalizeUaPhone(leadPhone)) setLeadPhone(formatUaPhone(leadPhone)); }} placeholder="+380 67 123 45 67" />{leadPhone && uaPhoneError(leadPhone) && <small className="fieldError">{uaPhoneError(leadPhone)}</small>}</label>
      <details className="entryTools">
        <summary>Вставити повідомлення</summary>
        <label>Текст заявки<textarea value={message} maxLength={4000} onChange={(event) => { setMessage(event.target.value); setPasteNotice(""); }}
          placeholder="Софія, 11 років, мама Олена, 0671234567" /></label>
        <button type="button" className="search" disabled={!message.trim()} onClick={fillFromMessage}>Підставити у форму</button>
        {pasteNotice && <p role="status">{pasteNotice}</p>}
      </details>
      {duplicateChecking && <div className="duplicateCheck pending"><span className="syncPulse" />Перевіряємо номер у CRM…</div>}
      {!duplicateChecking && duplicateMatches.length > 0 && <div className={"duplicateCheck " + (likelyDuplicate ? "blocked" : "warning")}>
        <b>{likelyDuplicate ? "Такий номер уже зареєстровано" : "Цей номер уже є в CRM"}</b>
        <small>{likelyDuplicate ? "Схоже, це вже існуюча дитина. Перевірте картку, щоб не створювати дубль." : "Можливо, це інша дитина з тієї самої сім’ї. Створення дозволено, але перевірте збіг."}</small>
        <div className="duplicateMatches">{duplicateMatches.slice(0, 4).map((match) => <button type="button" className="duplicateMatch" key={match.student_id} onClick={() => onOpenDuplicate(match)}>
          <span><b>{match.first_name} {match.last_name ?? ""}</b><small>{match.age ?? "—"} років · {crmStatusLabel(match.crm_status)}</small><small>{match.contact_name ?? "Контакт не вказано"}{match.contact_phone ? " · " + formatUaPhone(match.contact_phone) : ""}</small></span>
          <strong>Перевірити картку <UiIcon name="forward" size={16} /></strong>
        </button>)}</div>
      </div>}
        <label>Ім’я дитини *<input className={leadChildName && personNameError(leadChildName, "Ім’я дитини") ? "inputInvalid" : ""} value={leadChildName} maxLength={120} onChange={(event) => setLeadChildName(event.target.value)} placeholder="Максим" />{leadChildName && personNameError(leadChildName, "Ім’я дитини") && <small className="fieldError">{personNameError(leadChildName, "Ім’я дитини")}</small>}</label>
      <label>Ім’я відповідальної особи *<input className={leadContactName && personNameError(leadContactName, "Відповідальна особа") ? "inputInvalid" : ""} value={leadContactName} maxLength={160} autoComplete="name" onChange={(event) => setLeadContactName(event.target.value)} placeholder="Оксана або Оксана Петренко" /><small className="leadFormHint">Прізвище можна дописати пізніше</small>{leadContactName && personNameError(leadContactName, "Відповідальна особа") && <small className="fieldError">{personNameError(leadContactName, "Відповідальна особа")}</small>}</label>
      {!leadContactName.trim() && contactSuggestion && <button className="link" type="button"
        onClick={() => setLeadContactName(contactSuggestion)}>Підставити контакт · {contactSuggestion}</button>}
      <details className="entryTools" open={Boolean(leadChildLastName || leadChildPhone || leadAge !== "" || leadComment)}>
        <summary>Додаткові дані</summary>
        <div className="formTwo leadCreatePair">
          <label>Прізвище дитини<input className={leadChildLastName && personNameError(leadChildLastName, "Прізвище дитини") ? "inputInvalid" : ""} value={leadChildLastName} maxLength={120} onChange={(event) => setLeadChildLastName(event.target.value)} placeholder="Коваль" /><small className="leadFormHint">Необов’язково · можна дописати пізніше</small>{leadChildLastName && personNameError(leadChildLastName, "Прізвище дитини") && <small className="fieldError">{personNameError(leadChildLastName, "Прізвище дитини")}</small>}</label>
          <label>Вік дитини<input type="number" min={3} max={25} value={leadAge} onChange={(event) => setLeadAge(event.target.value === "" ? "" : Number(event.target.value))} /></label>
        </div>
          <label>Телефон дитини<input type="tel" inputMode="tel" maxLength={19} className={leadChildPhone && uaPhoneError(leadChildPhone, false) ? "inputInvalid" : ""} value={leadChildPhone} onChange={(event) => setLeadChildPhone(event.target.value)} onBlur={() => { if (normalizeUaPhone(leadChildPhone)) setLeadChildPhone(formatUaPhone(leadChildPhone)); }} placeholder="+380 67 123 45 67" /><small className="leadFormHint">Необов’язково</small>{leadChildPhone && uaPhoneError(leadChildPhone, false) && <small className="fieldError">{uaPhoneError(leadChildPhone, false)}</small>}</label>
        <label>Джерело<select value={leadSource} onChange={(event) => setLeadSource(event.target.value)}>
          <option value="phone">Телефон</option>
          <option value="website">Сайт</option>
          <option value="instagram">Instagram</option>
          <option value="recommendation">Рекомендація</option>
          <option value="walk-in">Зайшли особисто</option>
        </select></label>
        <label>Коментар<textarea value={leadComment} onChange={(event) => setLeadComment(event.target.value)} placeholder="Що цікавить, бажаний час, примітки…" /></label>
      </details>
      <button className="primary full" disabled={saving || duplicateChecking || likelyDuplicate || invalid} onClick={async () => {
        setSaving(true);
        try { await onCreate(); } finally { setSaving(false); }
      }}>{saving ? "Зберігаємо…" : duplicateChecking ? "Перевіряємо номер…" : likelyDuplicate ? "Перевірте існуючу картку" : "Створити заявку"}</button>
    </DialogSurface>
  </div>;
}
