import { useState } from "react";
import { personNameError, uaPhoneError } from "../../utils/contact";
import type { Lead } from "../leads/model";

export type QuickField = "first_name" | "last_name" | "contact_phone";
export type ContactChoice = { id: string; name: string; phone: string; primary: boolean };

export const studentColumns = {
  group: "Група й розклад",
  contact: "Контакт",
  subscription: "Абонемент",
  payment: "Оплата",
  due: "Наступна оплата",
} as const;

export type ColumnKey = keyof typeof studentColumns;
export type ColumnSetting = { id: ColumnKey; shown: boolean };
const defaults = (Object.keys(studentColumns) as ColumnKey[]).map(id => ({ id, shown: true }));

export function loadColumns(key: string): ColumnSetting[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) ?? "null");
    if (!Array.isArray(saved)) return defaults;
    const columns = saved.filter((item): item is ColumnSetting =>
      item && Object.hasOwn(studentColumns, item.id) && typeof item.shown === "boolean");
    return [...columns.filter((item, index) => columns.findIndex(column => column.id === item.id) === index),
      ...defaults.filter(item => !columns.some(column => column.id === item.id))];
  } catch {
    return defaults;
  }
}

export function ColumnPicker({ columns, onChange, showBilling }: {
  columns: ColumnSetting[]; onChange: (columns: ColumnSetting[]) => void; showBilling: boolean;
}) {
  const move = (index: number, offset: number) => {
    const next = [...columns];
    [next[index], next[index + offset]] = [next[index + offset], next[index]];
    onChange(next);
  };
  return <details className="entryTools">
    <summary>Колонки списку</summary>
    {columns.map(({ id, shown }, index) => (!showBilling && (id === "payment" || id === "due")) ? null :
      <div className="registryColumnSetting" key={id}>
        <label><input type="checkbox" checked={shown} onChange={e => onChange(columns.map(column =>
          column.id === id ? { ...column, shown: e.target.checked } : column))} /> {studentColumns[id]}</label>
        <button type="button" className="link" aria-label={`Підняти: ${studentColumns[id]}`} disabled={index === 0} onClick={() => move(index, -1)}>↑</button>
        <button type="button" className="link" aria-label={`Опустити: ${studentColumns[id]}`} disabled={index === columns.length - 1} onClick={() => move(index, 1)}>↓</button>
      </div>)}
  </details>;
}

const fields: Record<QuickField, string> = {
  first_name: "Ім’я дитини", last_name: "Прізвище дитини", contact_phone: "Телефон відповідального",
};

export function StudentQuickEditor({ student, onSave, onClose }: {
  student: Lead; onSave: (student: Lead, field: QuickField, value: string) => Promise<void>; onClose: () => void;
}) {
  const [field, setField] = useState<QuickField>("first_name");
  const values = { first_name: student.firstName ?? student.child.split(" ")[0], last_name: student.lastName ?? "", contact_phone: student.phone };
  const [value, setValue] = useState(values.first_name);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  return <form className="entryTools" onSubmit={async event => {
    event.preventDefault();
    if (saving) return;
    const issue = field === "contact_phone" ? uaPhoneError(value)
      : field === "last_name" && !value.trim() ? "" : personNameError(value, fields[field]);
    if (issue) { setError(issue); return; }
    setSaving(true);
    setError("");
    try { await onSave(student, field, value); onClose(); }
    catch (err) { setError(err instanceof Error ? err.message : "Не вдалося зберегти."); }
    finally { setSaving(false); }
  }}>
    <label>Поле<select value={field} disabled={saving} onChange={event => {
      const next = event.target.value as QuickField;
      setField(next);
      setValue(values[next]);
      setError("");
    }}>{Object.entries(fields).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
    <label>{fields[field]}<input type={field === "contact_phone" ? "tel" : "text"} value={value} maxLength={field === "contact_phone" ? 40 : 120} disabled={saving} onChange={e => setValue(e.target.value)} /></label>
    {field === "contact_phone" && <small>Якщо цей контакт спільний, номер зміниться в усіх пов’язаних картках.</small>}
    {error && <p className="fieldError" role="alert">{error}</p>}
    <div className="studentGroupActions">
      <button type="submit" disabled={saving || value.trim() === values[field].trim()}>Зберегти поле</button>
      <button type="button" disabled={saving} onClick={onClose}>Скасувати</button>
    </div>
  </form>;
}

export function PrimaryContactPicker({ contacts, onSave, onClose }: {
  contacts: ContactChoice[]; onSave: (id: string) => Promise<void>; onClose: () => void;
}) {
  const [selected, setSelected] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  return <form className="entryTools" onSubmit={async event => {
    event.preventDefault();
    if (saving || !selected) return;
    setSaving(true);
    setError("");
    try { await onSave(selected); onClose(); }
    catch (err) { setError(err instanceof Error ? err.message : "Не вдалося вибрати контакт."); }
    finally { setSaving(false); }
  }}>
    <label>Основний контакт<select value={selected} disabled={saving} onChange={event => setSelected(event.target.value)}>
      <option value="">Виберіть контакт</option>
      {contacts.map(contact => <option key={contact.id} value={contact.id}>{contact.name} · {contact.phone}{contact.primary ? " · основний" : ""}</option>)}
    </select></label>
    {error && <p className="fieldError" role="alert">{error}</p>}
    <div className="studentGroupActions">
      <button type="submit" disabled={saving || !selected}>Зберегти основний контакт</button>
      <button type="button" disabled={saving} onClick={onClose}>Скасувати</button>
    </div>
  </form>;
}
