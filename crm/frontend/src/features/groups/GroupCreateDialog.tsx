import { UiIcon } from "../../components/UiIcon";
import { DialogSurface } from "../../components/DialogSurface";
import type { Dispatch, SetStateAction } from "react";
import { ScheduleSlotEditor, type DraftScheduleSlot } from "../../components/ScheduleEditors";
import type { LocationDemo } from "../locations/types";
import type { StaffDemo } from "../staff/model";
import { candidateCompatibility } from "./matching";
import { hasDuplicateSlots, scheduleDraftLabel } from "./helpers";
import type { EntityId, Lead } from "../leads/model";

type Setter<T> = Dispatch<SetStateAction<T>>;
type MaybePromise = void | Promise<void>;

export type GroupCreateDialogProps = {
  open: boolean;
  proposalSchedule?: DraftScheduleSlot[];
  creating?: boolean;
  groupName: string;
  groupCapacity: number;
  groupLocationId: EntityId | "";
  newGroupTeacherId: EntityId | "";
  groupSchedule: DraftScheduleSlot[];
  groupScheduleEnabled: boolean;
  groupCreateError: string;
  selectedCandidates: EntityId[];
  leads: Lead[];
  activeLocations: LocationDemo[];
  activeTeachers: StaffDemo[];
  canManageStaff: boolean;
  setOpen: Setter<boolean>;
  setGroupName: Setter<string>;
  setGroupCapacity: Setter<number>;
  setGroupLocationId: Setter<EntityId | "">;
  setNewGroupTeacherId: Setter<EntityId | "">;
  setGroupSchedule: Setter<DraftScheduleSlot[]>;
  setGroupScheduleEnabled: Setter<boolean>;
  setGroupCreateError: Setter<string>;
  onCreateLocation: () => void;
  onCreateGroup: () => MaybePromise;
};

export function GroupCreateDialog({
  open,
  proposalSchedule,
  creating,
  groupName,
  groupCapacity,
  groupLocationId,
  newGroupTeacherId,
  groupSchedule,
  groupScheduleEnabled,
  groupCreateError,
  selectedCandidates,
  leads,
  activeLocations,
  activeTeachers,
  canManageStaff,
  setOpen,
  setGroupName,
  setGroupCapacity,
  setGroupLocationId,
  setNewGroupTeacherId,
  setGroupSchedule,
  setGroupScheduleEnabled,
  setGroupCreateError,
  onCreateLocation,
  onCreateGroup,
}: GroupCreateDialogProps) {
  if (!open) return null;

  return <div className="modalBackdrop">
    <DialogSurface aria-label="Створити групу" className="groupModal groupCreateModal" data-testid="group-create-dialog" onClick={(event) => event.stopPropagation()}>
      <button className="drawerClose" aria-label="Закрити створення групи" onClick={() => setOpen(false)}><UiIcon name="x" /></button>
      <h2>Створити групу</h2>
      <p className="modalIntro">{selectedCandidates.length
        ? `Буде зараховано ${selectedCandidates.length} ${selectedCandidates.length === 1 ? "учня" : "учнів"}. Їх можна змінити пізніше.`
        : "Учнів можна додати пізніше."}</p>
      <label>Назва групи<input autoFocus value={groupName} onChange={(event) => setGroupName(event.target.value)} placeholder="Наприклад: FPV Start 8–10" /></label>
      <div className="formTwo">
        <label>Місткість<input type="number" min={1} max={100} value={groupCapacity} onChange={(event) => setGroupCapacity(Number(event.target.value))} /></label>
        {activeLocations.length === 0
          ? <div className="groupLocationOptional">
              <b>Локація <small>(необов’язково)</small></b>
              <small>Групу можна створити без локації та вказати її пізніше.</small>
              <button className="search" type="button" onClick={onCreateLocation}><UiIcon name="plus" size={16} /> Створити локацію</button>
            </div>
          : activeLocations.length === 1
            ? <label>Локація <small>(необов’язково)</small><select value={groupLocationId} onChange={(event) => setGroupLocationId(event.target.value)}>
                <option value="">Без локації</option>
                <option value={activeLocations[0].id}>{activeLocations[0].name}</option>
              </select></label>
            : <label>Локація <small>(необов’язково)</small><select value={groupLocationId} onChange={(event) => { setGroupLocationId(event.target.value); setGroupCreateError(""); }}>
                <option value="">Без локації</option>
                {activeLocations.map((location) => <option value={location.id} key={location.id}>{location.name}</option>)}
              </select></label>}
      </div>
      {canManageStaff && <label>Викладач <small>(необов’язково)</small><select value={newGroupTeacherId} onChange={(event) => setNewGroupTeacherId(event.target.value)}>
        <option value="">Призначити пізніше</option>
        {activeTeachers.map((teacher) => <option value={teacher.id} key={teacher.id}>{teacher.fullName}</option>)}
      </select></label>}
      {proposalSchedule ? <div className="groupCreateSchedulePrompt"><div><b>Погоджений графік</b><small>{scheduleDraftLabel(proposalSchedule)}</small><small>Після створення відкриється розклад для вибору дати початку.</small></div></div> : !groupScheduleEnabled
        ? <div className="groupCreateSchedulePrompt">
            <div><b>Розклад</b><small>Необов’язково</small></div>
            <button className="groupCreateScheduleButton" type="button" aria-expanded={false} onClick={() => setGroupScheduleEnabled(true)}><UiIcon name="plus" size={16} /> Додати розклад</button>
          </div>
        : <div className="groupCreateScheduleSection">
            <div className="groupCreateScheduleHead">
              <div><b>Розклад групи</b><small>Обрані дні й час автоматично з’являться в календарі.</small></div>
              <button className="groupCreateScheduleRemove" type="button" onClick={() => setGroupScheduleEnabled(false)}>Прибрати</button>
            </div>
            <ScheduleSlotEditor value={groupSchedule} onChange={setGroupSchedule} />
          </div>}
      {selectedCandidates.length > 0 && <div className="selectedNames">{leads.filter((lead) => selectedCandidates.includes(lead.id)).map((lead) => {
        const compatibility = candidateCompatibility(lead, proposalSchedule ?? (groupScheduleEnabled ? groupSchedule : []), groupLocationId || null);
        return <span className={"candidateCompatibility " + compatibility.state} key={lead.id}>
          <b>{lead.child} · {lead.age}</b><small><UiIcon name={compatibility.icon} size={14} /> {compatibility.label}</small><small>{compatibility.detail}</small>
        </span>;
      })}</div>}
      {groupCreateError && <div className="groupCreateError">{groupCreateError}</div>}
      <button className="primary full" disabled={creating || !groupName.trim() || selectedCandidates.length > groupCapacity || (groupScheduleEnabled && hasDuplicateSlots(groupSchedule))} onClick={() => void onCreateGroup()}>
        {creating ? "Створюємо…" : !groupName.trim() ? "Вкажіть назву групи" : selectedCandidates.length > groupCapacity ? "Збільште місткість групи" : groupScheduleEnabled && hasDuplicateSlots(groupSchedule) ? "Приберіть однакові слоти" : selectedCandidates.length ? "Створити групу і зарахувати" : "Створити групу"}
      </button>
    </DialogSurface>
  </div>;
}
