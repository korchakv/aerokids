from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.core import (
    Enrollment, EnrollmentStatus, EnrollmentWeeklySchedule, GroupSchedule, LessonSession, LessonStatus, Student,
)
from app.services import crm


def schedule_history(
    db: Session, org_id: UUID, group_ids: list[UUID], student_ids: list[UUID] | None = None,
) -> dict[tuple[UUID, UUID], list[EnrollmentWeeklySchedule]]:
    statement = (
        select(Enrollment.group_id, Enrollment.student_id, EnrollmentWeeklySchedule)
        .join(EnrollmentWeeklySchedule, EnrollmentWeeklySchedule.enrollment_id == Enrollment.id)
        .where(Enrollment.organization_id == org_id, Enrollment.group_id.in_(group_ids))
        .order_by(EnrollmentWeeklySchedule.effective_on.desc())
    )
    if student_ids is not None:
        statement = statement.where(Enrollment.student_id.in_(student_ids))
    result = defaultdict(list)
    for group_id, student_id, schedule in db.execute(statement):
        result[group_id, student_id].append(schedule)
    return result


def rule_on(history: list[EnrollmentWeeklySchedule], day: date) -> EnrollmentWeeklySchedule | None:
    return next((rule for rule in history if rule.effective_on <= day), None)


def group_start_utc(starts_at: datetime) -> datetime:
    # Group sessions are persisted in UTC. SQLite returns a naive timestamp.
    return starts_at.astimezone(timezone.utc) if starts_at.tzinfo else starts_at.replace(tzinfo=timezone.utc)


def lesson_local_start(starts_at: datetime, zone: ZoneInfo) -> datetime:
    return group_start_utc(starts_at).astimezone(zone)


def is_expected(history: list[EnrollmentWeeklySchedule], start: datetime) -> bool:
    rule = rule_on(history, start.date())
    return rule is None or rule.weekday is None or (
        rule.weekday == start.weekday() and rule.start_time == start.time()
    )


def first_group_lesson_date(
    db: Session, org_id: UUID, group_id: UUID, student_id: UUID | None, not_before: date,
) -> date | None:
    from app.services.hardening import organization_timezone

    if student_id:
        from app.services.personal_schedule import next_dates
        dates = next_dates(db, org_id, [student_id], not_before)
        if student_id in dates:
            return dates[student_id]
    zone = organization_timezone(db, org_id)
    history = (
        schedule_history(db, org_id, [group_id], [student_id]).get((group_id, student_id), [])
        if student_id is not None else []
    )
    for start in db.scalars(select(LessonSession.starts_at).where(
        LessonSession.organization_id == org_id,
        LessonSession.group_id == group_id,
        LessonSession.status != LessonStatus.CANCELLED,
    ).order_by(LessonSession.starts_at)):
        local_start = lesson_local_start(start, zone)
        if local_start.date() >= not_before and is_expected(history, local_start):
            return local_start.date()
    return None


def scheduled_start_fallback(
    db: Session, org_id: UUID, group_id: UUID, student_id: UUID | None, not_before: date,
) -> date:
    if student_id is None:
        return not_before
    from app.services.personal_schedule import pattern_on
    pattern = pattern_on(db, org_id, student_id, not_before)
    if pattern:
        return min((not_before + timedelta(days=(s["weekday"] - not_before.weekday()) % 7)
                    for s in pattern.slots), default=not_before)
    history = schedule_history(db, org_id, [group_id], [student_id]).get((group_id, student_id), [])
    for offset in range(7):
        candidate = not_before + timedelta(days=offset)
        rule = rule_on(history, candidate)
        if rule is None or rule.weekday is None or candidate.weekday() == rule.weekday:
            return candidate
    return not_before


def set_schedule(
    db: Session, org_id: UUID, group_id: UUID, student_id: UUID, schedule_id: UUID | None,
    actor_id: UUID | None,
) -> None:
    from app.services.hardening import organization_today

    student = db.scalar(select(Student.id).where(
        Student.organization_id == org_id, Student.id == student_id,
    ).with_for_update())
    enrollment = db.scalar(select(Enrollment).where(
        Enrollment.organization_id == org_id,
        Enrollment.group_id == group_id,
        Enrollment.student_id == student_id,
        Enrollment.status.in_([EnrollmentStatus.ACTIVE, EnrollmentStatus.PAUSED]),
    ).with_for_update()) if student is not None else None
    if enrollment is None:
        raise HTTPException(404, "Учня немає у складі цієї групи")
    from app.services.personal_schedule import require_legacy
    require_legacy(db, org_id, student_id)
    slot = None
    if schedule_id is not None:
        slot = db.scalar(select(GroupSchedule).where(
            GroupSchedule.organization_id == org_id,
            GroupSchedule.group_id == group_id,
            GroupSchedule.id == schedule_id,
            GroupSchedule.is_active.is_(True),
        ))
        if slot is None:
            raise HTTPException(422, "Виберіть чинний час заняття цієї групи")

    effective_on = max(enrollment.started_at, organization_today(db, org_id))
    from app.services.personal_schedule import validate_legacy_seats
    validate_legacy_seats(db, org_id, student_id, group_id, effective_on, slot)
    current = db.get(EnrollmentWeeklySchedule, (enrollment.id, effective_on))
    if current is None:
        current = EnrollmentWeeklySchedule(enrollment_id=enrollment.id, effective_on=effective_on)
        db.add(current)
    current.weekday = slot.weekday if slot else None
    current.start_time = slot.start_time if slot else None
    crm.record_audit(db, org_id, "student", student_id, "enrollment.weekly_schedule_updated", {
        "group_id": str(group_id),
        "schedule_id": str(schedule_id) if schedule_id else None,
        "effective_on": effective_on.isoformat(),
    }, actor_id)
    db.commit()
