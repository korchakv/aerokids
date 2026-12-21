"""Keep monetary settlement separate from the number of billable visits."""
from collections import defaultdict
from uuid import UUID
from sqlalchemy import select, func, case
from app.models.hardening import IndividualSubscriptionUsage, IndividualLessonSession, IndividualAttendance
from app.models.core import (
    Attendance, LessonSession, LessonStatus, Payment, PaymentStatus, StudentSubscription,
    SubscriptionUsage, SubscriptionStatus, Student, Enrollment, EnrollmentStatus, PaymentTransaction,
)
from app.models.hardening_extensions import AttendanceDecision
from app.services import crm, hardening, weekly_attendance


def paid_units(included, paid, charge):
    if not included or charge <= 0:
        return 0
    return min(included, max(0, paid) * included // charge)


def pending_counts(db, org, ids):
    counts = dict(db.execute(select(AttendanceDecision.student_id, func.count())
        .join(LessonSession, LessonSession.id == AttendanceDecision.session_id)
        .where(AttendanceDecision.organization_id == org, AttendanceDecision.student_id.in_(ids),
               AttendanceDecision.pending_unit.is_(True), LessonSession.status == LessonStatus.COMPLETED)
        .group_by(AttendanceDecision.student_id)).all())
    for sid, n in db.execute(select(IndividualAttendance.student_id, func.count())
            .where(IndividualAttendance.organization_id == org, IndividualAttendance.student_id.in_(ids),
                   IndividualAttendance.pending_unit.is_(True)).group_by(IndividualAttendance.student_id)):
        counts[sid] = counts.get(sid, 0) + n
    return counts


def balances(db, org, ids):
    pending = pending_counts(db, org, ids)
    totals = defaultdict(int)
    for sid, count in pending.items():
        totals[sid] -= count
    packs = list(db.scalars(select(StudentSubscription).where(
        StudentSubscription.organization_id == org, StudentSubscription.student_id.in_(ids),
        StudentSubscription.status != SubscriptionStatus.CANCELLED,
        StudentSubscription.lessons_included > 0)))
    amounts = defaultdict(int)
    receipts = defaultdict(int)
    transactions = select(
        PaymentTransaction.payment_id.label("pid"),
        func.sum(case((PaymentTransaction.kind == "payment", PaymentTransaction.amount_minor),
                      (PaymentTransaction.kind == "refund", -PaymentTransaction.amount_minor), else_=0)).label("net"),
        func.sum(case((PaymentTransaction.kind == "adjustment_increase", PaymentTransaction.amount_minor),
                      (PaymentTransaction.kind == "adjustment_decrease", -PaymentTransaction.amount_minor), else_=0)).label("delta")
    ).where(PaymentTransaction.organization_id == org, PaymentTransaction.student_id.in_(ids)).group_by(
        PaymentTransaction.payment_id).subquery()
    for payment, net, delta in db.execute(select(Payment, transactions.c.net, transactions.c.delta)
            .outerjoin(transactions, transactions.c.pid == Payment.id).where(
            Payment.organization_id == org, Payment.student_id.in_(ids),
            Payment.subscription_id.is_not(None), Payment.status != PaymentStatus.CANCELLED)):
        charge = max(0, payment.amount_minor + (delta or 0))
        amounts[payment.subscription_id] += charge
        if net is None and payment.status == PaymentStatus.PAID:
            net = charge
        receipts[payment.subscription_id] += max(0, net or 0)
    used = defaultdict(int)
    for model in (SubscriptionUsage, IndividualSubscriptionUsage):
        for pid, count in db.execute(select(model.subscription_id, func.sum(model.units))
                .where(model.organization_id == org, model.student_id.in_(ids)).group_by(model.subscription_id)):
            used[pid] += count
    for pack in packs:
        totals[pack.student_id] += paid_units(pack.lessons_included, receipts[pack.id], amounts[pack.id]) - used[pack.id]
    return dict(totals)


def attach_pending(db, org, pack, actor):
    """Allocate oldest explicitly tracked debts, never infer debts from old marks."""
    from app.services.tariff_hardening import effective_plan
    from app.models.core import SubscriptionPlan
    from app.services.reconciliation import _create_group_renewal
    if not pack.lessons_included or pack.status not in (SubscriptionStatus.ACTIVE, SubscriptionStatus.EXPIRED):
        return
    db.scalar(select(Student.id).where(Student.id == pack.student_id, Student.organization_id == org).with_for_update())
    plan = effective_plan(db, org, pack, crm.scoped_get(db, SubscriptionPlan, org, pack.plan_id))
    if plan.usage_mode == "period":
        return
    if not plan.allow_debt:
        payment = db.scalar(select(Payment).where(Payment.organization_id == org,
            Payment.subscription_id == pack.id, Payment.status == PaymentStatus.PAID))
        if payment is None:
            return
    remaining = pack.lessons_included - hardening._subscription_used_units(db, org, pack.id)
    if remaining <= 0:
        return
    if pack.group_id is None:
        for entry in db.scalars(select(IndividualAttendance).join(IndividualLessonSession,
                IndividualLessonSession.id == IndividualAttendance.session_id).where(
                IndividualAttendance.organization_id == org, IndividualAttendance.student_id == pack.student_id,
                IndividualAttendance.pending_unit.is_(True), IndividualLessonSession.status == "completed")
                .order_by(IndividualLessonSession.starts_at)):
            entry.pending_unit = False
            db.add(IndividualSubscriptionUsage(organization_id=org, subscription_id=pack.id,
                student_id=pack.student_id, session_id=entry.session_id, units=1, source_status=entry.status))
            db.flush()
            remaining -= 1
            if not remaining:
                from app.services.reconciliation import _renew_individual
                _renew_individual(db, org, pack, plan, db.get(IndividualLessonSession, entry.session_id), actor)
                return
    rows = db.execute(select(AttendanceDecision, LessonSession, Attendance)
        .join(LessonSession, LessonSession.id == AttendanceDecision.session_id)
        .join(Attendance, (Attendance.session_id == LessonSession.id) & (Attendance.student_id == pack.student_id))
        .where(AttendanceDecision.organization_id == org, AttendanceDecision.student_id == pack.student_id,
               AttendanceDecision.pending_unit.is_(True), LessonSession.status == LessonStatus.COMPLETED,
               LessonSession.organization_id == org, Attendance.organization_id == org)
        .order_by(LessonSession.starts_at, LessonSession.id)).all()
    for decision, lesson, mark in rows:
        from app.services.personal_schedule import tariff_for
        shared = tariff_for(db, org, pack.student_id, hardening.group_lesson_date(db, org, lesson), lesson.id)
        if shared and (pack.plan_id != shared or pack.group_id is None):
            continue
        if not shared and pack.group_id and lesson.group_id != pack.group_id:
            continue
        db.add(SubscriptionUsage(organization_id=org, subscription_id=pack.id, student_id=pack.student_id,
            session_id=lesson.id, attendance_id=mark.id, units=1, source_status=mark.status.value))
        decision.pending_unit = False
        db.flush()
        crm.record_audit(db, org, "student", pack.student_id, "attendance.debt_allocated",
            {"session_id": str(lesson.id), "subscription_id": str(pack.id)}, actor)
        remaining -= 1
        if not remaining:
            _create_group_renewal(db, org, pack, plan, lesson, actor)
            break


def control(db, org):
    from datetime import datetime, timezone
    from app.models.core import BillingContact, StudentStatus, AttendanceStatus
    from app.services.billing_hardening import reminder_queue
    today = hardening.organization_today(db, org)
    students = {s.id: s for s in db.scalars(select(Student).where(
        Student.organization_id == org, Student.student_status == StudentStatus.ACTIVE))}
    amounts = balances(db, org, list(students))
    pending = pending_counts(db, org, list(students))
    next_dates = {}
    upcoming = db.execute(select(Enrollment.student_id, Enrollment.group_id, LessonSession.starts_at)
        .join(LessonSession, LessonSession.group_id == Enrollment.group_id)
        .where(Enrollment.organization_id == org, Enrollment.status == EnrollmentStatus.ACTIVE,
               LessonSession.organization_id == org, LessonSession.status == LessonStatus.SCHEDULED,
               LessonSession.starts_at > datetime.now(timezone.utc))
        .order_by(LessonSession.starts_at)).all()
    weekly_history = weekly_attendance.schedule_history(db, org, list({group_id for _, group_id, _ in upcoming}))
    zone = hardening.organization_timezone(db, org)
    for sid, group_id, start in upcoming:
        if sid in next_dates:
            continue
        local_start = weekly_attendance.lesson_local_start(start, zone)
        if weekly_attendance.is_expected(weekly_history.get((group_id, sid), []), local_start):
            next_dates[sid] = local_start.date()
    from app.services import personal_schedule
    next_dates.update(personal_schedule.next_dates(db, org, list(students), today, upcoming=True))
    invoices = defaultdict(list)
    for item in reminder_queue(db, org):
        invoices[item["student_id"]].append(item)
    parents = {}
    packs = {}
    for pack in db.scalars(select(StudentSubscription).where(StudentSubscription.organization_id == org,
            StudentSubscription.status.in_([SubscriptionStatus.ACTIVE, SubscriptionStatus.EXPIRED]),
            StudentSubscription.lessons_included > 0).order_by(StudentSubscription.starts_on, StudentSubscription.created_at)):
        packs[pack.student_id] = pack.id
        parents[pack.student_id] = pack.renewal_of_id
    history = defaultdict(list)
    for event in db.scalars(select(BillingContact).where(BillingContact.organization_id == org)
            .order_by(BillingContact.created_at.desc())):
        history[event.student_id].append(dict(task=event.task, outcome=event.outcome, follow_on=event.follow_on,
            created_at=event.created_at))
    open_payments = dict(db.execute(select(Payment.id, Payment.student_id).where(
        Payment.organization_id == org, Payment.status == PaymentStatus.PENDING)).all())
    rows = []
    for sid in sorted(set(amounts) | set(invoices) | set(history), key=str):
        balance = amounts.get(sid)
        actionable = balance is not None and balance <= 2 and (sid in packs or sid in pending)
        events = history[sid]
        latest = events[0] if events else None
        if latest and latest["follow_on"] and latest["task"].startswith("invoice/"):
            pid = UUID(latest["task"].split("/")[1])
            if open_payments.get(pid) == sid and not any(i["payment_id"] == pid for i in invoices[sid]):
                payment = crm.scoped_get(db, Payment, org, pid)
                money = crm.payment_financials(db, org, payment)
                if money["balance_minor"] > 0:
                    invoices[sid].append(dict(payment_id=pid, stage="follow", label="Повторний контакт",
                        due_date=payment.due_date, amount_minor=money["balance_minor"]))
        if not actionable and not invoices[sid]:
            continue
        student = students.get(sid) or crm.scoped_get(db, Student, org, sid)
        contact = crm._primary_contact_for_student(db, org, sid)
        if invoices[sid]:
            first = invoices[sid][0]
            task = f"invoice/{first['payment_id']}/{first['stage']}"
            label = first["label"]
            due = first["due_date"]
        else:
            task = f"visit/{packs.get(sid)}/{balance}"
            label = ("Борг за заняття" if balance < 0 else "Пакет закінчився" if balance == 0
                     else "Останнє оплачене заняття" if balance == 1 else "Залишилося два заняття")
            due = next_dates.get(sid) if balance == 1 else None
        follow = None
        if latest:
            same = latest["task"] == task
            same_invoice = task.startswith("invoice/") and latest["task"].split("/")[:2] == task.split("/")[:2]
            same_pack = latest["task"].startswith("visit/") and actionable and latest["task"].split("/")[1] in ({str(packs.get(sid))} | ({str(parents[sid])} if parents.get(sid) and balance <= 0 else set()))
            if same or same_invoice or same_pack:
                follow = latest["follow_on"]
                if follow and follow <= today:
                    label = "Повторний контакт"
        rows.append(dict(student_id=sid, name=" ".join(filter(None, [student.first_name, student.last_name])),
            contact=contact.full_name if contact else None, phone=contact.phone if contact else None,
            task=task, label=label, due=due, follow=follow, waiting=bool(follow and follow > today),
            balance=balance, pending=pending.get(sid, 0), history=events[:10],
            invoices=[dict(id=i["payment_id"], amount=i["amount_minor"], due=i["due_date"]) for i in invoices[sid]]))
    review = db.execute(select(Student.first_name, Student.last_name, LessonSession.starts_at, LessonSession.id)
        .select_from(Attendance).join(Student, Student.id == Attendance.student_id)
        .join(LessonSession, LessonSession.id == Attendance.session_id)
        .outerjoin(AttendanceDecision, (AttendanceDecision.student_id == Student.id) &
                   (AttendanceDecision.session_id == LessonSession.id))
        .outerjoin(SubscriptionUsage, (SubscriptionUsage.session_id == LessonSession.id) &
                   (SubscriptionUsage.student_id == Student.id))
        .where(Attendance.organization_id == org, Student.organization_id == org, LessonSession.organization_id == org,
               LessonSession.status == LessonStatus.COMPLETED, Attendance.status == AttendanceStatus.PRESENT,
               SubscriptionUsage.id.is_(None), AttendanceDecision.pending_unit.is_(None))
        .order_by(LessonSession.starts_at.desc())).all()
    return dict(rows=sorted(rows, key=lambda r: (r["waiting"], r["balance"] or 0, r["name"])),
        balances=amounts, today=today, review=[dict(name=f"{a} {b or ''}", starts_at=t, lesson_id=i) for a,b,t,i in review])
