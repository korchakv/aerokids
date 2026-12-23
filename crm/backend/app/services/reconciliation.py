from __future__ import annotations

from datetime import datetime, timedelta, timezone
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import delete, func, select
from app.core.config import settings
from sqlalchemy.orm import Session

from app.models.core import (
    Attendance,
    AttendanceStatus,
    LessonSession,
    LessonStatus,
    MakeupCredit,
    Payment,
    PaymentStatus,
    PaymentTransaction,
    Student,
    StudentStatus,
    StudentSubscription,
    SubscriptionPlan,
    SubscriptionStatus,
    SubscriptionUsage,
)
from app.models.hardening import (
    IndividualAttendance,
    IndividualLessonSession,
    IndividualSubscriptionUsage,
    LessonDerivedBilling,
    LessonFinalization,
    MakeupCompletionLink,
)
from app.models.hardening_extensions import AttendanceDecision, IndividualDerivedBilling
from app.services import crm, hardening, weekly_attendance


def _upsert_decision(
    db: Session,
    org_id: UUID,
    session_id: UUID,
    student_id: UUID,
    consume_lesson: bool | None,
    actor_user_id: UUID | None,
) -> AttendanceDecision:
    row = db.scalar(select(AttendanceDecision).where(
        AttendanceDecision.organization_id == org_id,
        AttendanceDecision.session_id == session_id,
        AttendanceDecision.student_id == student_id,
    ))
    if row is None:
        row = AttendanceDecision(
            organization_id=org_id,
            session_id=session_id,
            student_id=student_id,
            consume_lesson=consume_lesson,
            updated_by_user_id=actor_user_id,
        )
        db.add(row)
    else:
        row.consume_lesson = consume_lesson
        row.updated_by_user_id = actor_user_id
        row.updated_at = datetime.now(timezone.utc)
    return row


def _decision_map(db: Session, org_id: UUID, session_id: UUID) -> dict[UUID, bool | None]:
    return {
        row.student_id: row.consume_lesson
        for row in db.scalars(select(AttendanceDecision).where(
            AttendanceDecision.organization_id == org_id,
            AttendanceDecision.session_id == session_id,
        ))
    }


def _create_group_renewal(
    db: Session,
    org_id: UUID,
    subscription: StudentSubscription,
    plan: SubscriptionPlan,
    session: LessonSession,
    actor_user_id: UUID | None,
) -> None:
    included = subscription.lessons_included if subscription.lessons_included is not None else plan.lessons_included
    if not settings.legacy_invoice_billing or not subscription.auto_renew or plan.renewal_trigger != "last_lesson" or included is None or not plan.is_active:
        return
    if hardening._subscription_used_units(db, org_id, subscription.id) < included:
        return
    existing = db.scalar(select(StudentSubscription.id).where(
        StudentSubscription.organization_id == org_id,
        StudentSubscription.renewal_of_id == subscription.id,
        StudentSubscription.status != SubscriptionStatus.CANCELLED,
    ))
    if existing is not None:
        return
    from app.services.personal_schedule import tariff_for
    shared = subscription.group_id and tariff_for(db, org_id, subscription.student_id,
        hardening.group_lesson_date(db, org_id, session), session.id) == subscription.plan_id
    existing_successor = db.scalar(select(StudentSubscription.id).where(
        StudentSubscription.organization_id == org_id,
        StudentSubscription.student_id == subscription.student_id,
        ((StudentSubscription.group_id.is_not(None)) & (StudentSubscription.plan_id == subscription.plan_id))
        if shared else StudentSubscription.group_id == subscription.group_id,
        StudentSubscription.starts_on > subscription.starts_on,
        StudentSubscription.status != SubscriptionStatus.CANCELLED,
    ).limit(1))
    if existing_successor is not None:
        return
    student = crm.scoped_get(db, Student, org_id, subscription.student_id)
    if student.student_status != StudentStatus.ACTIVE:
        return
    organization = crm.require_organization(db, org_id)
    not_before = hardening.group_lesson_date(db, org_id, session) + timedelta(days=1)
    group_id = subscription.group_id or session.group_id
    deadline = weekly_attendance.first_group_lesson_date(
        db, org_id, group_id, subscription.student_id, not_before,
    )
    next_start = deadline or weekly_attendance.scheduled_start_fallback(
        db, org_id, group_id, subscription.student_id, not_before,
    )
    # Overpayments stay attached to their original payment and do not fund a new pack.
    credit_before = max(0, subscription.credit_minor)
    applied_credit = 0
    carry_credit = 0
    amount_due = plan.price_minor
    child = StudentSubscription(
        organization_id=org_id,
        student_id=subscription.student_id,
        plan_id=plan.id,
        group_id=subscription.group_id,
        status=SubscriptionStatus.ACTIVE,
        starts_on=next_start,
        ends_on=crm._subscription_end_date(next_start, plan.period_days),
        price_minor=plan.price_minor,
        period_days=plan.period_days,
        lessons_included=plan.lessons_included,
        lesson_unit_price_minor=crm._lesson_unit_price(plan.price_minor, plan.lessons_included),
        credit_minor=carry_credit,
        discount_minor=0,
        discount_label=None,
        auto_renew=True,
        renewal_of_id=subscription.id,
    )
    db.add(child)
    db.flush()
    payment = Payment(
        organization_id=org_id,
        student_id=subscription.student_id,
        subscription_id=child.id,
        amount_minor=amount_due,
        currency=organization.currency,
        due_date=deadline,
        note=f"{plan.name} · продовження після фіналізації заняття",
        status=PaymentStatus.PAID if amount_due == 0 else PaymentStatus.PENDING,
        paid_at=datetime.now(timezone.utc) if amount_due == 0 else None,
    )
    db.add(payment)
    db.flush()
    db.add(LessonDerivedBilling(
        organization_id=org_id,
        session_id=session.id,
        parent_subscription_id=subscription.id,
        renewal_subscription_id=child.id,
        payment_id=payment.id,
        parent_credit_before_minor=credit_before,
    ))
    subscription.status = SubscriptionStatus.EXPIRED
    crm.record_audit(db, org_id, "student", subscription.student_id, "subscription.renewed_after_finalized_lesson", {
        "session_id": str(session.id),
        "previous_subscription_id": str(subscription.id),
        "subscription_id": str(child.id),
        "payment_id": str(payment.id),
        "amount_due_minor": amount_due,
    }, actor_user_id)


def finalize_group_lesson(db: Session, org_id: UUID, session: LessonSession, actor_user_id: UUID | None) -> None:
    finalization = db.scalar(select(LessonFinalization).where(
        LessonFinalization.organization_id == org_id,
        LessonFinalization.session_id == session.id,
    ))
    if finalization is not None:
        return

    lesson_date = hardening.group_lesson_date(db, org_id, session)
    roster = hardening.lesson_roster_ids(db, org_id, session)
    marks = list(db.scalars(select(Attendance).where(
        Attendance.organization_id == org_id,
        Attendance.session_id == session.id,
    )))
    if roster and not roster.issubset({row.student_id for row in marks}):
        raise HTTPException(status_code=409, detail="Перед завершенням відмітьте всіх учнів цього заняття")

    for mark in marks:
        allocate(db, org_id, session, mark, actor_user_id)
    session.status = LessonStatus.COMPLETED
    db.add(LessonFinalization(
        organization_id=org_id,
        session_id=session.id,
        finalized_by_user_id=actor_user_id,
        revision=1,
    ))
    crm.record_audit(db, org_id, "lesson_session", session.id, "lesson.finalized", {
        "marked_count": len(marks),
        "lesson_date": lesson_date.isoformat(),
    }, actor_user_id)


def annotate_marks(db, org, lesson_id, rows):
    decisions = {d.student_id: d for d in db.scalars(select(AttendanceDecision).where(
        AttendanceDecision.organization_id == org, AttendanceDecision.session_id == lesson_id))}
    used = set(db.scalars(select(SubscriptionUsage.student_id).where(
        SubscriptionUsage.organization_id == org, SubscriptionUsage.session_id == lesson_id)))
    for row in rows:
        d = decisions.get(row.student_id)
        row.pending_unit = bool(d and d.pending_unit)
        row.consume_lesson = row.student_id in used or row.pending_unit
    return rows


def allocate(db, org, lesson, mark, actor):
    d = db.scalar(select(AttendanceDecision).where(AttendanceDecision.organization_id == org,
        AttendanceDecision.student_id == mark.student_id, AttendanceDecision.session_id == lesson.id))
    if not d:
        d = _upsert_decision(db, org, lesson.id, mark.student_id, None, actor)
    d.pending_unit = False
    from app.models.core import TrialLesson, TrialStatus
    if not settings.legacy_invoice_billing and (
        mark.status not in (AttendanceStatus.PRESENT, AttendanceStatus.LATE)
        or db.scalar(select(TrialLesson.id).where(TrialLesson.organization_id == org,
            TrialLesson.student_id == mark.student_id, TrialLesson.lesson_session_id == lesson.id,
            TrialLesson.status.in_([TrialStatus.SCHEDULED, TrialStatus.COMPLETED]))) is not None
    ):
        d.consume_lesson = False
        db.flush()
        return
    if mark.status == AttendanceStatus.ABSENT:
        from app.models.core import LessonBooking
        booking = db.get(LessonBooking, (mark.student_id, lesson.id))
        if booking and booking.source_id and booking.organization_id == org:
            d.consume_lesson = False
            db.flush()
            return
    eligible = hardening._eligible_subscription(db, org, mark.student_id,
        hardening.group_lesson_date(db, org, lesson), lesson.group_id, lesson.id)
    if not eligible:
        d.pending_unit = mark.status in (AttendanceStatus.PRESENT, AttendanceStatus.LATE) or (
            mark.status == AttendanceStatus.ABSENT and d.consume_lesson is True)
        db.flush()
        return
    pack, plan = eligible
    if hardening._should_consume(plan, mark.status, d.consume_lesson):
        db.add(SubscriptionUsage(organization_id=org, subscription_id=pack.id,
            student_id=mark.student_id, session_id=lesson.id, attendance_id=mark.id,
            units=1, source_status=mark.status.value))
        db.flush()
        _create_group_renewal(db, org, pack, plan, lesson, actor)
    db.flush()


def reverse_unit(db, org, lesson, mark, actor):
    # Only reverse the corrected pupil. Keep paid successors and their receipts.
    usage = db.scalar(select(SubscriptionUsage).where(SubscriptionUsage.organization_id == org,
        SubscriptionUsage.attendance_id == mark.id))
    if not usage:
        return
    parent = crm.scoped_get(db, StudentSubscription, org, usage.subscription_id)
    db.delete(usage)
    db.flush()
    if not settings.legacy_invoice_billing:
        return
    link = db.scalar(select(LessonDerivedBilling).where(LessonDerivedBilling.organization_id == org,
        LessonDerivedBilling.parent_subscription_id == parent.id))
    if not link:
        return
    child = crm.scoped_get(db, StudentSubscription, org, link.renewal_subscription_id)
    payment = crm.scoped_get(db, Payment, org, link.payment_id)
    if payment.status != PaymentStatus.PENDING or db.scalar(select(PaymentTransaction.id).where(
            PaymentTransaction.payment_id == payment.id).limit(1)):
        return
    later = db.scalar(select(SubscriptionUsage).join(LessonSession, LessonSession.id == SubscriptionUsage.session_id)
        .where(SubscriptionUsage.subscription_id == child.id, SubscriptionUsage.organization_id == org)
        .order_by(LessonSession.starts_at).limit(1))
    if later:
        later.subscription_id = parent.id
        link.session_id = later.session_id
        moved = crm.scoped_get(db, LessonSession, org, later.session_id)
        payment.due_date = weekly_attendance.first_group_lesson_date(
            db, org, child.group_id or moved.group_id, child.student_id,
            hardening.group_lesson_date(db, org, moved) + timedelta(days=1),
        )
        db.flush()
        return
    if hardening._subscription_used_units(db, org, child.id) or db.scalar(select(StudentSubscription.id).where(
            StudentSubscription.renewal_of_id == child.id).limit(1)):
        return
    payment.status = PaymentStatus.CANCELLED
    child.status = SubscriptionStatus.CANCELLED
    parent.status = SubscriptionStatus.ACTIVE
    db.delete(link)
    db.flush()


def save_group_attendance(
    db: Session,
    org_id: UUID,
    session_id: UUID,
    items,
    actor_user_id: UUID | None,
    role,
    override_reason=None,
) -> list[Attendance]:
    session = db.scalar(select(LessonSession).where(
        LessonSession.organization_id == org_id,
        LessonSession.id == session_id,
    ).with_for_update())
    if session is None:
        raise HTTPException(status_code=404, detail="Заняття не знайдено")
    hardening.ensure_group_access(db, org_id, actor_user_id, role, session.group_id)
    existing_finalization = db.scalar(select(LessonFinalization.id).where(
        LessonFinalization.organization_id == org_id,
        LessonFinalization.session_id == session.id,
    ))
    from app.services.lesson_control import balances
    from app.models.core import StaffRole
    start = session.starts_at
    if start.tzinfo is None:
        start = start.replace(tzinfo=timezone.utc)
    if session.status == LessonStatus.CANCELLED:
        raise HTTPException(409, "Скасоване заняття не можна провести")
    privileged = role in (StaffRole.OWNER, StaffRole.ADMIN)
    if actor_user_id and start > datetime.now(timezone.utc) and not (privileged and (override_reason or "").strip()):
        raise HTTPException(409, "Майбутнє заняття потребує підтвердження адміністратора та причини")
    submitted_ids = {item.student_id for item in items}
    lesson_date = hardening.group_lesson_date(db, org_id, session)
    # Finalization also bills marks saved in earlier batches.
    billing_ids = submitted_ids if existing_finalization else (
        submitted_ids | hardening.historical_roster_ids(db, org_id, session.group_id, lesson_date)
        | set(db.scalars(select(Attendance.student_id).where(
            Attendance.organization_id == org_id, Attendance.session_id == session.id,
        )))
    )
    list(db.scalars(select(Student.id).where(Student.organization_id == org_id,
        Student.id.in_(billing_ids)).order_by(Student.id).with_for_update()))
    roster = hardening.lesson_roster_ids(db, org_id, session)
    if len(submitted_ids) != len(items):
        raise HTTPException(status_code=422, detail="Учень переданий двічі")
    if not submitted_ids.issubset(roster):
        raise HTTPException(status_code=409, detail="Можна відмічати лише учнів, які мають це заняття у своєму розкладі")

    before = balances(db, org_id, billing_ids)
    previous_decisions = _decision_map(db, org_id, session.id)
    changes = []
    result: list[Attendance] = []
    for mark in items:
        if settings.legacy_invoice_billing and mark.status == AttendanceStatus.LATE:
            previous = db.scalar(select(Attendance).where(
                Attendance.organization_id == org_id,
                Attendance.session_id == session.id,
                Attendance.student_id == mark.student_id,
            ))
            if previous is None or previous.status != AttendanceStatus.LATE:
                raise HTTPException(status_code=422, detail="Статус «Запізнення» залишено лише для старої історії")
        row = db.scalar(select(Attendance).where(
            Attendance.organization_id == org_id,
            Attendance.session_id == session.id,
            Attendance.student_id == mark.student_id,
        ))
        explicit = mark.consume_lesson if settings.legacy_invoice_billing and mark.status == AttendanceStatus.ABSENT else None
        old = previous_decisions.get(mark.student_id)
        if row and mark.status == row.status == AttendanceStatus.ABSENT and explicit is None:
            explicit = old
        changed = row is None or row.status != mark.status or (
            mark.status == AttendanceStatus.ABSENT and bool(old) != bool(explicit))
        if row is None:
            row = Attendance(organization_id=org_id, session_id=session.id, student_id=mark.student_id)
            db.add(row)
        if changed:
            changes.append((row, row.status.value if row.status else None))
            if existing_finalization and row.id:
                reverse_unit(db, org_id, session, row, actor_user_id)
        row.status = mark.status
        row.note = mark.note
        _upsert_decision(db, org_id, session.id, mark.student_id, explicit, actor_user_id)
        result.append(row)
    db.flush()

    marked = set(db.scalars(select(Attendance.student_id).where(
        Attendance.organization_id == org_id,
        Attendance.session_id == session.id,
    )))
    if existing_finalization:
        for row, _ in changes:
            allocate(db, org_id, session, row, actor_user_id)
    elif not roster or roster.issubset(marked):
        finalize_group_lesson(db, org_id, session, actor_user_id)
    db.flush()
    after = balances(db, org_id, billing_ids)
    if not (privileged and (override_reason or "").strip()) and any(
        balance < -2 and balance < before.get(student_id, 0) for student_id, balance in after.items()
    ):
        raise HTTPException(409, "Борг перевищить два заняття. Потрібне рішення адміністратора та причина.")
    for row, old_status in changes:
        balance = after.get(row.student_id, 0)
        crm.record_audit(db, org_id, "student", row.student_id, "attendance.reconciled", {
            "session_id": str(session.id), "before": old_status, "after": row.status.value,
            "balance": balance, "reason": override_reason, "note": row.note}, actor_user_id)
    crm.record_audit(db, org_id, "lesson_session", session.id, "attendance.saved_reconciled", {
        "marked_count": len(result),
        "historical_roster_count": len(roster),
    }, actor_user_id)
    db.commit()
    for row in result:
        db.refresh(row)
    return annotate_marks(db, org_id, session.id, result)


def reopen_group_lesson(db: Session, org_id: UUID, session_id: UUID, actor_user_id: UUID | None, role) -> LessonSession:
    session = crm.scoped_get(db, LessonSession, org_id, session_id)
    hardening.ensure_group_access(db, org_id, actor_user_id, role, session.group_id)
    hardening._reopen_group_lesson_no_commit(db, org_id, session, actor_user_id)
    db.commit()
    db.refresh(session)
    return session


def _individual_next_start(db: Session, org_id: UUID, session: IndividualLessonSession):
    lesson_date = hardening._local_date(db, org_id, session.starts_at)
    rows = list(db.scalars(select(IndividualLessonSession).where(
        IndividualLessonSession.organization_id == org_id,
        IndividualLessonSession.student_id == session.student_id,
        IndividualLessonSession.id != session.id,
        IndividualLessonSession.status != "cancelled",
    ).order_by(IndividualLessonSession.starts_at)))
    for row in rows:
        candidate = hardening._local_date(db, org_id, row.starts_at)
        if candidate > lesson_date:
            return candidate
    return None


def _reopen_individual_no_commit(db: Session, org_id: UUID, session: IndividualLessonSession) -> None:
    links = list(db.scalars(select(IndividualDerivedBilling).where(
        IndividualDerivedBilling.organization_id == org_id,
        IndividualDerivedBilling.session_id == session.id,
    )))
    for link in links if settings.legacy_invoice_billing else []:
        payment = crm.scoped_get(db, Payment, org_id, link.payment_id)
        transactions = list(db.scalars(select(PaymentTransaction).where(
            PaymentTransaction.organization_id == org_id,
            PaymentTransaction.payment_id == payment.id,
        )))
        child = crm.scoped_get(db, StudentSubscription, org_id, link.renewal_subscription_id)
        parent = crm.scoped_get(db, StudentSubscription, org_id, link.parent_subscription_id)
        if transactions or payment.status in {PaymentStatus.PAID, PaymentStatus.REFUNDED} or hardening._subscription_used_units(db, org_id, child.id):
            continue
        payment.status = PaymentStatus.CANCELLED
        child.status = SubscriptionStatus.CANCELLED
        parent.credit_minor = link.parent_credit_before_minor
        parent.status = SubscriptionStatus.ACTIVE
        db.delete(link)
    db.execute(delete(IndividualSubscriptionUsage).where(
        IndividualSubscriptionUsage.organization_id == org_id,
        IndividualSubscriptionUsage.session_id == session.id,
    ))
    session.status = "scheduled"
    session.finalized_at = None


def _renew_individual(
    db: Session,
    org_id: UUID,
    subscription: StudentSubscription,
    plan: SubscriptionPlan,
    session: IndividualLessonSession,
    actor_user_id: UUID | None,
) -> None:
    included = subscription.lessons_included if subscription.lessons_included is not None else plan.lessons_included
    if not settings.legacy_invoice_billing or not subscription.auto_renew or plan.renewal_trigger != "last_lesson" or included is None or not plan.is_active:
        return
    if hardening._subscription_used_units(db, org_id, subscription.id) < included:
        return
    if db.scalar(select(StudentSubscription.id).where(
        StudentSubscription.organization_id == org_id,
        StudentSubscription.renewal_of_id == subscription.id,
        StudentSubscription.status != SubscriptionStatus.CANCELLED,
    )) is not None:
        return
    if db.scalar(select(StudentSubscription.id).where(
        StudentSubscription.organization_id == org_id,
        StudentSubscription.student_id == subscription.student_id,
        StudentSubscription.group_id.is_(None),
        StudentSubscription.starts_on > subscription.starts_on,
        StudentSubscription.status != SubscriptionStatus.CANCELLED,
    ).limit(1)) is not None:
        return
    student = crm.scoped_get(db, Student, org_id, subscription.student_id)
    if student.student_status != StudentStatus.ACTIVE:
        return
    organization = crm.require_organization(db, org_id)
    deadline = _individual_next_start(db, org_id, session)
    next_start = deadline or hardening._local_date(db, org_id, session.starts_at) + timedelta(days=1)
    # Historical overpayments stay on the original subscription/payment.
    credit_before = max(0, subscription.credit_minor)
    applied_credit = 0
    carry_credit = 0
    amount_due = plan.price_minor
    child = StudentSubscription(
        organization_id=org_id,
        student_id=student.id,
        plan_id=plan.id,
        group_id=None,
        status=SubscriptionStatus.ACTIVE,
        starts_on=next_start,
        ends_on=crm._subscription_end_date(next_start, plan.period_days),
        price_minor=plan.price_minor,
        period_days=plan.period_days,
        lessons_included=plan.lessons_included,
        lesson_unit_price_minor=crm._lesson_unit_price(plan.price_minor, plan.lessons_included),
        credit_minor=carry_credit,
        discount_minor=0,
        discount_label=None,
        auto_renew=True,
        renewal_of_id=subscription.id,
    )
    db.add(child)
    db.flush()
    payment = Payment(
        organization_id=org_id,
        student_id=student.id,
        subscription_id=child.id,
        amount_minor=amount_due,
        currency=organization.currency,
        due_date=deadline,
        note=f"{plan.name} · індивідуальне продовження",
        status=PaymentStatus.PAID if amount_due == 0 else PaymentStatus.PENDING,
        paid_at=datetime.now(timezone.utc) if amount_due == 0 else None,
    )
    db.add(payment)
    db.flush()
    db.add(IndividualDerivedBilling(
        organization_id=org_id,
        session_id=session.id,
        parent_subscription_id=subscription.id,
        renewal_subscription_id=child.id,
        payment_id=payment.id,
        parent_credit_before_minor=credit_before,
    ))
    subscription.status = SubscriptionStatus.EXPIRED
    crm.record_audit(db, org_id, "student", student.id, "subscription.individual_renewal", {
        "session_id": str(session.id),
        "subscription_id": str(child.id),
        "payment_id": str(payment.id),
    }, actor_user_id)


def save_individual_attendance(
    db: Session,
    org_id: UUID,
    session_id: UUID,
    status: AttendanceStatus,
    note: str | None,
    actor_user_id: UUID | None,
    role=None, override_reason=None, consume_lesson=None,
) -> IndividualAttendance:
    if settings.legacy_invoice_billing and status == AttendanceStatus.LATE:
        raise HTTPException(status_code=422, detail="Статус «Запізнення» більше не використовується")
    session = db.scalar(select(IndividualLessonSession).where(
        IndividualLessonSession.organization_id == org_id,
        IndividualLessonSession.id == session_id,
    ).with_for_update())
    if session is None:
        raise HTTPException(status_code=404, detail="Індивідуальне заняття не знайдено")
    if session.status == "cancelled":
        raise HTTPException(status_code=409, detail="Скасоване заняття не можна провести")
    from app.services.lesson_control import balances
    from app.models.core import StaffRole
    allowed = role in (StaffRole.ADMIN, StaffRole.OWNER) and (override_reason or "").strip()
    start = session.starts_at
    if actor_user_id and (start if start.tzinfo else start.replace(tzinfo=timezone.utc)) > datetime.now(timezone.utc) and not allowed:
        raise HTTPException(409, "Проведення наперед потребує причини та рішення адміністратора")
    db.scalar(select(Student.id).where(Student.id == session.student_id, Student.organization_id == org_id).with_for_update())
    before = balances(db, org_id, [session.student_id]).get(session.student_id, 0)

    mark = db.scalar(select(IndividualAttendance).where(
        IndividualAttendance.organization_id == org_id,
        IndividualAttendance.session_id == session.id,
    ))
    if not settings.legacy_invoice_billing:
        consume_lesson = None
    if session.status == "completed":
        if mark and mark.status == status.value and consume_lesson is None:
            mark.note = note
            db.commit()
            db.refresh(mark)
            return mark
        _reopen_individual_no_commit(db, org_id, session)
        db.flush()
    if mark is None:
        mark = IndividualAttendance(
            organization_id=org_id,
            session_id=session.id,
            student_id=session.student_id,
            status=status.value,
            note=note,
        )
        db.add(mark)
    else:
        mark.status = status.value
        mark.note = note
        mark.updated_at = datetime.now(timezone.utc)
    db.flush()

    lesson_date = hardening._local_date(db, org_id, session.starts_at)
    eligible = hardening._eligible_subscription(db, org_id, session.student_id, lesson_date, None)
    mark.pending_unit = eligible is None and (status in (AttendanceStatus.PRESENT, AttendanceStatus.LATE) or
        (status == AttendanceStatus.ABSENT and consume_lesson is True))
    if eligible is not None:
        subscription, plan = eligible
        if hardening._should_consume(plan, status, consume_lesson):
            db.add(IndividualSubscriptionUsage(
                organization_id=org_id,
                session_id=session.id,
                subscription_id=subscription.id,
                student_id=session.student_id,
                units=1,
                source_status=status.value,
            ))
            db.flush()
            _renew_individual(db, org_id, subscription, plan, session, actor_user_id)
    session.status = "completed"
    session.finalized_at = datetime.now(timezone.utc)
    db.flush()
    after = balances(db, org_id, [session.student_id]).get(session.student_id, 0)
    if after < -2 and after < before and not allowed:
        raise HTTPException(409, "Борг перевищить два заняття. Потрібна згода адміністратора.")
    crm.record_audit(db, org_id, "student", session.student_id, "individual_lesson.finalized_reconciled", {
        "session_id": str(session.id),
        "status": status.value,
    }, actor_user_id)
    db.commit()
    db.refresh(mark)
    return mark
