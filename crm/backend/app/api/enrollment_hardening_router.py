from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.api.deps import OrgAccess, get_db, get_org_access
from app.schemas import EnrollmentCreate, EnrollmentRead, EnrollmentWeeklyScheduleUpdate, StudentTransfer
from app.services import enrollment_hardening, hardening, weekly_attendance


router = APIRouter()


def _require_students(access: OrgAccess = Depends(get_org_access), db: Session = Depends(get_db)) -> OrgAccess:
    if not hardening.has_capability(db, access.organization_id, access.user_id, access.role, "students.manage"):
        raise HTTPException(status_code=403, detail="Недостатньо прав для роботи з учнями")
    return access


@router.post("/enrollments", response_model=EnrollmentRead, status_code=201)
def create_enrollment(
    data: EnrollmentCreate,
    access: OrgAccess = Depends(_require_students),
    db: Session = Depends(get_db),
):
    return enrollment_hardening.enroll(
        db,
        access.organization_id,
        data.student_id,
        data.group_id,
        data.started_at,
        access.user_id,
    )


@router.post("/students/{student_id}/transfer", response_model=EnrollmentRead)
def transfer_student(
    student_id: UUID,
    data: StudentTransfer,
    access: OrgAccess = Depends(_require_students),
    db: Session = Depends(get_db),
):
    return enrollment_hardening.transfer(
        db,
        access.organization_id,
        student_id,
        data.to_group_id,
        data.started_at,
        access.user_id,
    )


@router.put("/groups/{group_id}/members/{student_id}/weekly-schedule", status_code=204)
def set_weekly_schedule(
    group_id: UUID,
    student_id: UUID,
    data: EnrollmentWeeklyScheduleUpdate,
    access: OrgAccess = Depends(_require_students),
    db: Session = Depends(get_db),
):
    hardening.ensure_group_access(db, access.organization_id, access.user_id, access.role, group_id)
    weekly_attendance.set_schedule(
        db, access.organization_id, group_id, student_id, data.schedule_id, access.user_id,
    )


from datetime import date
from app.services import personal_schedule as personal


def _planner(access: OrgAccess = Depends(_require_students), db: Session = Depends(get_db)):
    if hardening.strict_group_ids_for_user(db, access.organization_id, access.user_id, access.role) is not None:
        raise HTTPException(403, "Потрібен доступ до всіх груп")
    return access


@router.get("/students/{student_id}/schedule-options")
def options(student_id: UUID, effective_on: date | None = None, access: OrgAccess = Depends(_planner),
            db: Session = Depends(get_db)):
    return personal.Calendar(db, access.organization_id, student_id, effective_on).options(db)


@router.put("/students/{student_id}/personal-schedule", status_code=204)
def change_pattern(student_id: UUID, data: personal.Pattern, access: OrgAccess = Depends(_planner),
                   db: Session = Depends(get_db)):
    personal.save(db, access.organization_id, student_id, data, access.user_id)


@router.post("/students/{student_id}/bookings", status_code=204)
def book(student_id: UUID, data: personal.Reservation, access: OrgAccess = Depends(_planner),
         db: Session = Depends(get_db)):
    personal.reserve(db, access.organization_id, student_id, data, access.user_id)


@router.delete("/students/{student_id}/bookings/{session_id}", status_code=204)
def undo_booking(student_id: UUID, session_id: UUID, access: OrgAccess = Depends(_planner),
                 db: Session = Depends(get_db)):
    personal.cancel(db, access.organization_id, student_id, session_id, access.user_id)
