"""Core group CRUD domain service extracted from the legacy CRM facade."""

from __future__ import annotations

from datetime import date, datetime, time, timezone
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.models.core import (
    Attendance,
    AttendanceStatus,
    Contact,
    Enrollment,
    EnrollmentStatus,
    Group,
    GroupSchedule,
    GroupStaff,
    LessonSession,
    LessonStatus,
    Location,
    MakeupCredit,
    Organization,
    Payment,
    PaymentStatus,
    PaymentTransaction,
    StaffRole,
    Student,
    StudentContact,
    StudentStatus,
    StudentSubscription,
    SubscriptionPlan,
    SubscriptionStatus,
    SubscriptionUsage,
)
from app.services import audit_service, billing_service, weekly_attendance, workspace_service


def _require_organization(db: Session, org_id: UUID) -> Organization:
    organization = db.get(Organization, org_id)
    if organization is None:
        raise HTTPException(status_code=404, detail="Organization not found")
    return organization


def _scoped_get(db: Session, model, org_id: UUID, item_id: UUID):
    item = db.scalar(select(model).where(model.id == item_id, model.organization_id == org_id))
    if item is None:
        raise HTTPException(status_code=404, detail="Not found")
    return item


def create_group(db: Session, org_id: UUID, data) -> Group:
    _require_organization(db, org_id)
    if data.location_id:
        _scoped_get(db, Location, org_id, data.location_id)
    if data.min_age and data.max_age and data.min_age > data.max_age:
        raise HTTPException(status_code=422, detail="min_age cannot be greater than max_age")
    item = Group(organization_id=org_id, **data.model_dump())
    db.add(item)
    db.commit()
    db.refresh(item)
    return item


def update_group(
    db: Session,
    org_id: UUID,
    group_id: UUID,
    data,
    actor_user_id: UUID | None = None,
) -> Group:
    group = _scoped_get(db, Group, org_id, group_id)
    if data.location_id is not None:
        _scoped_get(db, Location, org_id, data.location_id)

    enrolled_count = len(list(db.scalars(select(Enrollment.id).where(
        Enrollment.organization_id == org_id,
        Enrollment.group_id == group.id,
        Enrollment.status.in_([EnrollmentStatus.ACTIVE, EnrollmentStatus.PAUSED]),
    ))))
    if data.capacity < enrolled_count:
        raise HTTPException(
            status_code=422,
            detail=f"Місткість групи не може бути меншою за кількість учасників ({enrolled_count}).",
        )

    group.name = data.name
    group.location_id = data.location_id
    group.capacity = data.capacity
    group.min_age = data.min_age
    group.max_age = data.max_age

    existing_schedules = list(db.scalars(select(GroupSchedule).where(
        GroupSchedule.organization_id == org_id,
        GroupSchedule.group_id == group.id,
    )))
    schedules_by_key = {(item.weekday, item.start_time): item for item in existing_schedules}
    desired_keys: set[tuple[int, time]] = set()

    for slot in data.schedule_slots:
        slot_time = time.fromisoformat(slot.start_time)
        key = (slot.weekday, slot_time)
        desired_keys.add(key)
        existing = schedules_by_key.get(key)
        if existing is None:
            db.add(GroupSchedule(
                organization_id=org_id,
                group_id=group.id,
                weekday=slot.weekday,
                start_time=slot_time,
                duration_minutes=slot.duration_minutes,
                is_active=True,
            ))
        else:
            existing.duration_minutes = slot.duration_minutes
            existing.is_active = True

    for existing in existing_schedules:
        if (existing.weekday, existing.start_time) not in desired_keys:
            existing.is_active = False

    audit_service.record_audit(
        db,
        org_id,
        "group",
        group.id,
        "group.updated",
        {
            "name": group.name,
            "location_id": str(group.location_id) if group.location_id else None,
            "capacity": group.capacity,
            "schedule_slots": [
                {
                    "weekday": slot.weekday,
                    "start_time": slot.start_time,
                    "duration_minutes": slot.duration_minutes,
                }
                for slot in data.schedule_slots
            ],
        },
        actor_user_id=actor_user_id,
    )
    db.commit()
    db.refresh(group)
    return group


def delete_group(
    db: Session,
    org_id: UUID,
    group_id: UUID,
    actor_user_id: UUID | None = None,
) -> None:
    group = _scoped_get(db, Group, org_id, group_id)

    enrollment = db.scalar(select(Enrollment.id).where(
        Enrollment.organization_id == org_id,
        Enrollment.group_id == group.id,
    ).limit(1))
    if enrollment is not None:
        raise HTTPException(
            status_code=409,
            detail="У цій групі є або були учні. Щоб не втратити історію навчання, таку групу видалити не можна.",
        )

    subscription = db.scalar(select(StudentSubscription.id).where(
        StudentSubscription.organization_id == org_id,
        StudentSubscription.group_id == group.id,
    ).limit(1))
    if subscription is not None:
        raise HTTPException(
            status_code=409,
            detail="Ця група вже використовується в абонементах. Щоб не втратити фінансову історію, її видалити не можна.",
        )

    lessons = list(db.scalars(select(LessonSession).where(
        LessonSession.organization_id == org_id,
        LessonSession.group_id == group.id,
    )))
    completed_lesson = next((lesson for lesson in lessons if lesson.status == LessonStatus.COMPLETED), None)
    if completed_lesson is not None:
        raise HTTPException(
            status_code=409,
            detail="У цієї групи вже є проведене заняття. Щоб не втратити історію, таку групу видалити не можна.",
        )

    lesson_ids = [lesson.id for lesson in lessons]
    if lesson_ids:
        attendance = db.scalar(select(Attendance.id).where(
            Attendance.organization_id == org_id,
            Attendance.session_id.in_(lesson_ids),
        ).limit(1))
        if attendance is not None:
            raise HTTPException(
                status_code=409,
                detail="У заняттях цієї групи вже є відмітки відвідування. Щоб не втратити історію, групу видалити не можна.",
            )

        usage = db.scalar(select(SubscriptionUsage.id).where(
            SubscriptionUsage.organization_id == org_id,
            SubscriptionUsage.session_id.in_(lesson_ids),
        ).limit(1))
        if usage is not None:
            raise HTTPException(
                status_code=409,
                detail="Заняття цієї групи вже враховані в абонементах. Щоб не втратити історію, групу видалити не можна.",
            )

        makeup = db.scalar(select(MakeupCredit.id).where(
            MakeupCredit.organization_id == org_id,
            (MakeupCredit.original_session_id.in_(lesson_ids) | MakeupCredit.target_session_id.in_(lesson_ids)),
        ).limit(1))
        if makeup is not None:
            raise HTTPException(
                status_code=409,
                detail="Із заняттями цієї групи пов’язане відпрацювання. Спочатку завершіть або приберіть його.",
            )

    if lesson_ids:
        db.execute(delete(LessonSession).where(
            LessonSession.organization_id == org_id,
            LessonSession.group_id == group.id,
        ))

    db.execute(delete(GroupSchedule).where(
        GroupSchedule.organization_id == org_id,
        GroupSchedule.group_id == group.id,
    ))
    db.execute(delete(GroupStaff).where(
        GroupStaff.organization_id == org_id,
        GroupStaff.group_id == group.id,
    ))
    db.flush()

    audit_service.record_audit(
        db,
        org_id,
        "group",
        group.id,
        "group.deleted",
        {
            "name": group.name,
            "removed_empty_lesson_placeholders": len(lesson_ids),
        },
        actor_user_id=actor_user_id,
    )
    db.delete(group)
    db.commit()


def list_groups(db: Session, org_id: UUID) -> list[Group]:
    return list(
        db.scalars(
            select(Group)
            .where(Group.organization_id == org_id, Group.is_active.is_(True))
            .order_by(Group.name)
        )
    )


def group_roster(db: Session, org_id: UUID, group_id: UUID, user_id: UUID | None = None, role: StaffRole = StaffRole.OWNER) -> list[dict]:
    workspace_service.ensure_group_access(db, org_id, user_id, role, group_id)
    rows = db.execute(
        select(Student)
        .join(Enrollment, Enrollment.student_id == Student.id)
        .where(
            Enrollment.organization_id == org_id,
            Enrollment.group_id == group_id,
            Enrollment.status == EnrollmentStatus.ACTIVE,
            Student.organization_id == org_id,
            Student.student_status == StudentStatus.ACTIVE,
        )
        .order_by(Student.first_name, Student.last_name)
    ).scalars().all()
    return [{
        "student_id": student.id,
        "first_name": student.first_name,
        "last_name": student.last_name,
        "age": student.age_at_inquiry,
    } for student in rows]



def group_detail(db: Session, org_id: UUID, group_id: UUID, user_id: UUID | None = None, role: StaffRole = StaffRole.OWNER) -> dict:
    """Return one group detail using a bounded number of SQL queries.

    The previous implementation loaded student/contact/attendance/billing data
    inside the enrollment loop, which made query count grow with every member
    and every payment. This projection batches each domain once and preserves
    the existing API response shape.
    """
    if role == StaffRole.ACCOUNTANT:
        group = _scoped_get(db, Group, org_id, group_id)
    else:
        group = workspace_service.ensure_group_access(db, org_id, user_id, role, group_id)
    organization = _require_organization(db, org_id)

    schedules = list(db.scalars(
        select(GroupSchedule)
        .where(
            GroupSchedule.organization_id == org_id,
            GroupSchedule.group_id == group.id,
            GroupSchedule.is_active.is_(True),
        )
        .order_by(GroupSchedule.weekday, GroupSchedule.start_time)
    ))
    from app.models.core import PersonalSchedule, LessonBooking
    enrollment_rows = db.execute(select(Enrollment, *[
        select(model.student_id).where(model.organization_id == org_id,
            model.student_id == Enrollment.student_id).exists() for model in (PersonalSchedule, LessonBooking)
    ]).where(Enrollment.organization_id == org_id, Enrollment.group_id == group.id,
        Enrollment.status.in_([EnrollmentStatus.ACTIVE, EnrollmentStatus.PAUSED]))
        .order_by(Enrollment.started_at, Enrollment.id)).all()
    enrollments = [r[0] for r in enrollment_rows]
    personalized = [r[0].student_id for r in enrollment_rows if r[1] or r[2]]
    if not enrollments:
        return {"group": group, "schedules": schedules, "members": []}

    student_ids = [item.student_id for item in enrollments]
    weekly_history = weekly_attendance.schedule_history(db, org_id, [group.id], student_ids)
    try:
        local_zone = ZoneInfo(organization.timezone)
    except (ValueError, KeyError):
        local_zone = ZoneInfo("UTC")
    today = datetime.now(local_zone).date()
    students = {
        item.id: item
        for item in db.scalars(
            select(Student).where(
                Student.organization_id == org_id,
                Student.id.in_(student_ids),
            )
        )
    }

    primary_contacts: dict[UUID, Contact] = {}
    contact_rows = db.execute(
        select(StudentContact.student_id, Contact)
        .join(Contact, Contact.id == StudentContact.contact_id)
        .where(
            StudentContact.organization_id == org_id,
            StudentContact.student_id.in_(student_ids),
            Contact.organization_id == org_id,
        )
        .order_by(
            StudentContact.student_id,
            StudentContact.is_primary.desc(),
            Contact.created_at.asc(),
            Contact.id.asc(),
        )
    ).all()
    for student_id, contact in contact_rows:
        primary_contacts.setdefault(student_id, contact)

    attendance_by_student: dict[UUID, dict[str, int]] = {
        student_id: {"present": 0, "absent": 0, "late": 0, "excused": 0}
        for student_id in student_ids
    }
    attendance_rows = db.execute(
        select(Attendance.student_id, Attendance.status, func.count(Attendance.id))
        .join(LessonSession, LessonSession.id == Attendance.session_id)
        .where(
            Attendance.organization_id == org_id,
            Attendance.student_id.in_(student_ids),
            LessonSession.organization_id == org_id,
            LessonSession.group_id == group.id,
        )
        .group_by(Attendance.student_id, Attendance.status)
    ).all()
    status_key = {
        AttendanceStatus.PRESENT: "present",
        AttendanceStatus.ABSENT: "absent",
        AttendanceStatus.LATE: "late",
        AttendanceStatus.EXCUSED: "excused",
    }
    for student_id, status, count in attendance_rows:
        key = status_key.get(status)
        if key is not None:
            attendance_by_student.setdefault(
                student_id,
                {"present": 0, "absent": 0, "late": 0, "excused": 0},
            )[key] = int(count)

    # Teachers receive academic data only. This is both a privacy rule and
    # avoids performing finance queries only to strip them later.
    finance_visible = role in {
        StaffRole.OWNER,
        StaffRole.ADMIN,
        StaffRole.MANAGER,
        StaffRole.ACCOUNTANT,
    }
    from app.services.lesson_control import paid_units
    pending_visits = {}
    payments_by_student: dict[UUID, list[Payment]] = {student_id: [] for student_id in student_ids}
    subscriptions_by_student: dict[UUID, list[StudentSubscription]] = {student_id: [] for student_id in student_ids}
    plans_by_id: dict[UUID, SubscriptionPlan] = {}
    usage_by_subscription: dict[UUID, int] = {}

    if finance_visible:
        payment_rows = list(db.scalars(
            select(Payment)
            .where(
                Payment.organization_id == org_id,
                Payment.student_id.in_(student_ids),
            )
            .order_by(Payment.student_id, Payment.created_at.desc(), Payment.id.desc())
        ))
        for payment in payment_rows:
            payments_by_student.setdefault(payment.student_id, []).append(payment)

        payment_ids = [payment.id for payment in payment_rows]
        transactions_by_payment: dict[UUID, list[PaymentTransaction]] = {
            payment_id: [] for payment_id in payment_ids
        }
        if payment_ids:
            for transaction in db.scalars(
                select(PaymentTransaction)
                .where(
                    PaymentTransaction.organization_id == org_id,
                    PaymentTransaction.payment_id.in_(payment_ids),
                )
                .order_by(PaymentTransaction.payment_id, PaymentTransaction.occurred_at, PaymentTransaction.id)
            ):
                transactions_by_payment.setdefault(transaction.payment_id, []).append(transaction)

        for payment in payment_rows:
            transactions = transactions_by_payment.get(payment.id, [])
            increases = sum(item.amount_minor for item in transactions if item.kind == "adjustment_increase")
            decreases = sum(item.amount_minor for item in transactions if item.kind == "adjustment_decrease")
            adjusted_amount = max(0, payment.amount_minor + increases - decreases)
            paid_minor = sum(item.amount_minor for item in transactions if item.kind == "payment")
            refunded_minor = sum(item.amount_minor for item in transactions if item.kind == "refund")
            if not transactions and payment.status == PaymentStatus.PAID:
                paid_minor = adjusted_amount
            net_paid = max(0, paid_minor - refunded_minor)
            payment.adjusted_amount_minor = adjusted_amount
            payment.paid_minor = paid_minor
            payment.refunded_minor = refunded_minor
            payment.balance_minor = max(0, adjusted_amount - net_paid)
            payment.credit_minor = max(0, net_paid - adjusted_amount)

        subscriptions = list(db.scalars(
            select(StudentSubscription)
            .where(
                StudentSubscription.organization_id == org_id,
                StudentSubscription.student_id.in_(student_ids),
            )
            .order_by(
                StudentSubscription.student_id,
                StudentSubscription.starts_on.desc(),
                StudentSubscription.created_at.desc(),
                StudentSubscription.id.desc(),
            )
        ))
        subscription_by_id = {item.id: item for item in subscriptions}
        for subscription in subscriptions:
            subscriptions_by_student.setdefault(subscription.student_id, []).append(subscription)

        for payment in payment_rows:
            linked = subscription_by_id.get(payment.subscription_id) if payment.subscription_id else None
            payment.plan_id = linked.plan_id if linked else None

        plan_ids = {item.plan_id for item in subscriptions}
        if plan_ids:
            plans_by_id = {
                plan.id: plan
                for plan in db.scalars(
                    select(SubscriptionPlan).where(
                        SubscriptionPlan.organization_id == org_id,
                        SubscriptionPlan.id.in_(plan_ids),
                    )
                )
            }

        subscription_ids = {item.id for items in subscriptions_by_student.values() for item in items}
        from sqlalchemy import literal, union_all
        from app.models.hardening import IndividualSubscriptionUsage, IndividualAttendance
        from app.models.hardening_extensions import AttendanceDecision
        parts = [
            select(literal("used"), model.subscription_id, func.sum(model.units))
            .where(model.organization_id == org_id, model.subscription_id.in_(subscription_ids))
            .group_by(model.subscription_id)
            for model in (SubscriptionUsage, IndividualSubscriptionUsage)
        ]
        for model in (AttendanceDecision, IndividualAttendance):
            statement = select(literal("pending"), model.student_id, func.count()).select_from(model).where(
                model.organization_id == org_id, model.student_id.in_(student_ids), model.pending_unit.is_(True))
            if model is AttendanceDecision:
                statement = statement.join(LessonSession, LessonSession.id == model.session_id).where(
                    LessonSession.status == LessonStatus.COMPLETED)
            parts.append(statement.group_by(model.student_id))
        for kind, key, count in db.execute(union_all(*parts)):
            target = usage_by_subscription if kind == "used" else pending_visits
            target[key] = target.get(key, 0) + int(count)
    from app.core.config import settings
    next_session_by_student = {}
    if finance_visible and settings.legacy_invoice_billing:
        next_session_rows = db.execute(
            select(Enrollment.student_id, LessonSession.starts_at)
            .join(LessonSession, LessonSession.group_id == Enrollment.group_id)
            .where(
                Enrollment.organization_id == org_id,
                Enrollment.group_id == group.id,
                Enrollment.status == EnrollmentStatus.ACTIVE,
                LessonSession.organization_id == org_id,
                LessonSession.group_id == group.id,
                LessonSession.status == LessonStatus.SCHEDULED,
                LessonSession.starts_at > datetime.now(timezone.utc),
            )
            .order_by(Enrollment.student_id, LessonSession.starts_at.asc())
        ).all()
        for student_id, starts_at in next_session_rows:
            local_start = weekly_attendance.lesson_local_start(starts_at, local_zone)
            if weekly_attendance.is_expected(weekly_history.get((group.id, student_id), []), local_start):
                next_session_by_student.setdefault(student_id, local_start.date())

    from app.services import personal_schedule
    if finance_visible and personalized and settings.legacy_invoice_billing:
        next_session_by_student.update(personal_schedule.next_dates(db, org_id, personalized, today, upcoming=True))
    personal = {}
    for rule in (db.scalars(select(PersonalSchedule).where(PersonalSchedule.organization_id == org_id,
            PersonalSchedule.student_id.in_(personalized)).order_by(PersonalSchedule.effective_on)) if personalized else []):
        if rule.effective_on <= today or rule.student_id not in personal:
            personal[rule.student_id] = rule
    members = []
    for enrollment in enrollments:
        student = students.get(enrollment.student_id)
        if student is None:
            # Tenant integrity audit should catch this, but a broken historical
            # reference must not crash the whole group detail response.
            continue
        contact = primary_contacts.get(student.id)

        attendance_counts = attendance_by_student.get(
            student.id,
            {"present": 0, "absent": 0, "late": 0, "excused": 0},
        )
        attendance_total = sum(attendance_counts.values())
        attended = attendance_counts["present"] + attendance_counts["late"]
        attendance_summary = {
            **attendance_counts,
            "total": attendance_total,
            "attendance_rate": round(attended / attendance_total * 100, 1) if attendance_total else 0.0,
        }

        payment_rows = payments_by_student.get(student.id, []) if finance_visible else []
        billing = None
        if finance_visible:
            subscriptions = subscriptions_by_student.get(student.id, [])
            latest_subscription = subscriptions[0] if subscriptions else None
            plan = plans_by_id.get(latest_subscription.plan_id) if latest_subscription else None
            pending = [
                item for item in payment_rows
                if item.status != PaymentStatus.CANCELLED and item.balance_minor > 0
            ]
            total_paid_lessons = 0
            total_used_lessons = 0
            total_remaining_lessons = 0
            for subscription in subscriptions:
                if subscription.status == SubscriptionStatus.CANCELLED:
                    continue
                subscription_plan = plans_by_id.get(subscription.plan_id)
                included = subscription.lessons_included
                if included is None and subscription.period_days is None and subscription_plan:
                    included = subscription_plan.lessons_included
                if included is None or included <= 0:
                    continue
                unit_price = subscription.lesson_unit_price_minor
                if unit_price is None:
                    unit_price = int(round(max(0, subscription.price_minor - subscription.discount_minor) / included))
                linked_payments = [
                    item for item in payment_rows if item.subscription_id == subscription.id
                ]
                net_paid = sum(max(0, item.paid_minor - item.refunded_minor) for item in linked_payments)
                paid_lessons = paid_units(included, net_paid, sum(p.adjusted_amount_minor for p in linked_payments if p.status != PaymentStatus.CANCELLED))
                used_for_subscription = usage_by_subscription.get(subscription.id, 0)
                total_paid_lessons += paid_lessons
                total_used_lessons += used_for_subscription
            total_used_lessons += pending_visits.get(student.id, 0)
            total_remaining_lessons = total_paid_lessons - total_used_lessons

            next_due_date = None
            if total_remaining_lessons == 1:
                next_due_date = next_session_by_student.get(student.id)

            last_paid = next(
                (item for item in payment_rows if item.paid_minor - item.refunded_minor > 0),
                None,
            )
            if not settings.legacy_invoice_billing:
                pending = []
            if pending:
                next_due_date = min((bill.due_date for bill in pending if bill.due_date), default=None)
            if pending and next_due_date and next_due_date < today:
                billing_status = "overdue"
            elif pending and next_due_date == today:
                billing_status = "due"
            elif pending:
                billing_status = "upcoming"
            elif total_remaining_lessons > 0:
                billing_status = "current"
            else:
                billing_status = "no_plan"

            billing = {
                "status": billing_status,
                "plan_name": plan.name if plan else None,
                "lessons_used": total_used_lessons,
                "lessons_included": total_paid_lessons,
                "lessons_remaining": total_remaining_lessons,
                "amount_due_minor": sum(item.balance_minor for item in pending),
                "next_due_date": next_due_date,
                "last_paid_at": last_paid.paid_at if last_paid else None,
                "last_paid_minor": (
                    last_paid.paid_minor - last_paid.refunded_minor
                    if last_paid
                    else None
                ),
                "subscription_ends_on": latest_subscription.ends_on if latest_subscription else None,
            }

        weekly_rule = weekly_attendance.rule_on(
            weekly_history.get((group.id, student.id), []), max(today, enrollment.started_at),
        )
        members.append({
            "student_id": student.id,
            "first_name": student.first_name,
            "last_name": student.last_name,
            "student_phone": student.phone,
            "age": student.age_at_inquiry,
            "contact_name": contact.full_name if contact else None,
            "contact_phone": contact.phone if contact else None,
            "enrollment_started_at": enrollment.started_at,
            "enrollment_status": enrollment.status,
            "personal_slots": personal[student.id].slots if student.id in personal else None,
            "weekly_weekday": weekly_rule.weekday if weekly_rule else None,
            "weekly_start_time": weekly_rule.start_time if weekly_rule else None,
            "attendance": attendance_summary,
            "billing": billing,
            "payments": payment_rows,
        })

    return {"group": group, "schedules": schedules, "members": members}

