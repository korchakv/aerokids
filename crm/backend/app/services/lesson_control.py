"""Keep monetary settlement separate from the number of billable visits."""
from app.core.config import settings
from collections import defaultdict
from sqlalchemy import select, func, case
from app.models.hardening import IndividualSubscriptionUsage, IndividualLessonSession, IndividualAttendance
from app.models.core import (
    Attendance, LessonSession, LessonStatus, Payment, PaymentStatus, StudentSubscription,
    SubscriptionUsage, SubscriptionStatus, Student, PaymentTransaction,
)
from app.models.hardening_extensions import AttendanceDecision
from app.services import crm, hardening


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


def balances(db, org, ids, *, pending=None):
    if pending is None:
        pending = pending_counts(db, org, ids)
    totals = defaultdict(int)
    for sid, count in pending.items():
        totals[sid] -= count
    for pack, credited, used in pack_summary(db, org, ids):
        totals[pack.student_id] += credited - used
    return dict(totals)


def pack_summary(db, org, ids):
    packs = list(db.scalars(select(StudentSubscription).where(
        StudentSubscription.organization_id == org, StudentSubscription.student_id.in_(ids),
        StudentSubscription.status != SubscriptionStatus.CANCELLED,
        StudentSubscription.lessons_included > 0).order_by(StudentSubscription.created_at, StudentSubscription.id)))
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
        yield pack, paid_units(pack.lessons_included, receipts[pack.id], amounts[pack.id]), used[pack.id]


def attach_pending(db, org, pack, actor):
    """Allocate oldest explicitly tracked debts, never infer debts from old marks."""
    from app.services.tariff_hardening import effective_plan
    from app.models.core import SubscriptionPlan
    from app.services.reconciliation import _create_group_renewal
    if not pack.lessons_included or pack.status not in (SubscriptionStatus.ACTIVE, SubscriptionStatus.EXPIRED):
        return
    db.scalar(select(Student.id).where(Student.id == pack.student_id, Student.organization_id == org).with_for_update())
    plan = effective_plan(db, org, pack, crm.scoped_get(db, SubscriptionPlan, org, pack.plan_id))
    if not settings.legacy_invoice_billing:
        remaining = next((n - used for sub, n, used in pack_summary(db, org, [pack.student_id])
                          if sub.id == pack.id), 0)
        if remaining > 0:
            allocate_debt(db, org, pack, remaining, actor)
        return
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
    if not settings.legacy_invoice_billing:
        from app.services.visit_billing import overview
        return overview(db, org)
    from datetime import datetime, timezone
    from app.models.core import BillingContact, StudentStatus, AttendanceStatus
    today = hardening.organization_today(db, org)
    students = {s.id: s for s in db.scalars(select(Student).where(
        Student.organization_id == org, Student.student_status == StudentStatus.ACTIVE))}
    pending = pending_counts(db, org, list(students))
    amounts = balances(db, org, list(students), pending=pending)
    # A visit balance, a package size and a receivable are different quantities.
    # Project a single per-student state for the dashboard, registry and queue.
    from app.models.core import SubscriptionPlan
    from app.models.hardening_extensions import SubscriptionRuleSnapshot
    from app.services.personal_schedule import next_dates as scheduled_dates

    next_dates = scheduled_dates(db, org, list(students), today, upcoming=True, include_legacy=True)
    for sid, start in db.execute(select(IndividualLessonSession.student_id, func.min(IndividualLessonSession.starts_at))
            .where(IndividualLessonSession.organization_id == org, IndividualLessonSession.status == "scheduled",
                   IndividualLessonSession.starts_at > datetime.now(timezone.utc))
            .group_by(IndividualLessonSession.student_id)):
        local = hardening._local_date(db, org, start)
        if sid in students and (not next_dates.get(sid) or local < next_dates[sid]):
            next_dates[sid] = local

    charges = defaultdict(list)
    invoice_packs = {}
    latest = {}
    for payment in db.scalars(select(Payment).where(Payment.organization_id == org,
            Payment.status != PaymentStatus.CANCELLED).order_by(Payment.created_at, Payment.id)):
        latest[payment.student_id] = payment.id
        if payment.status != PaymentStatus.PENDING:
            continue
        balance = crm.payment_financials(db, org, payment)["balance_minor"]
        if balance > 0:
            invoice_packs[payment.id] = payment.subscription_id
            charges[payment.student_id].append(dict(id=payment.id, amount=balance, due=payment.due_date))
    packs = {}
    rules = {}
    duplicates = set()
    seen = set()
    for pack, trigger in db.execute(select(StudentSubscription,
            func.coalesce(SubscriptionRuleSnapshot.renewal_trigger, SubscriptionPlan.renewal_trigger))
            .join(SubscriptionPlan, SubscriptionPlan.id == StudentSubscription.plan_id)
            .outerjoin(SubscriptionRuleSnapshot, (SubscriptionRuleSnapshot.subscription_id == StudentSubscription.id)
                       & (SubscriptionRuleSnapshot.organization_id == org))
            .where(StudentSubscription.organization_id == org, SubscriptionPlan.organization_id == org,
                   StudentSubscription.status != SubscriptionStatus.CANCELLED,
                   StudentSubscription.lessons_included > 0)
            .order_by(StudentSubscription.starts_on, StudentSubscription.created_at, StudentSubscription.id)):
        key = (pack.student_id, pack.plan_id, pack.starts_on, pack.group_id)
        if key in seen:
            duplicates.add(pack.student_id)
        seen.add(key)
        packs[pack.student_id] = pack
        rules[pack.student_id] = trigger
    history = defaultdict(list)
    for event in db.scalars(select(BillingContact).where(BillingContact.organization_id == org)
            .order_by(BillingContact.created_at.desc(), BillingContact.id.desc())):
        history[event.student_id].append(dict(task=event.task, outcome=event.outcome, follow_on=event.follow_on,
            created_at=event.created_at))
    rows, states, checks = [], {}, []
    for sid in sorted(set(amounts) | set(charges) | set(packs), key=str):
        balance = amounts.get(sid)
        pack = packs.get(sid)
        active = sid in students
        paused = pack is not None and pack.status == SubscriptionStatus.PAUSED
        bills = sorted(charges[sid], key=lambda i: (i["due"] is None, i["due"] or today))
        first = bills[0] if bills else None
        deadline = first["due"] if first else None
        overdue = bool(deadline and deadline < today)
        debt = balance is not None and balance < 0
        stage = crm._payment_reminder_stage(deadline, today) if deadline else None
        low = active and not paused and balance is not None and balance <= 2 and (pack or sid in pending)
        if overdue:
            label = stage[1]
        elif debt:
            label = "Борг за заняття"
        elif first:
            label = stage[1] if stage else "Очікується оплата" if deadline else "Рахунок без дати"
        elif paused:
            label = "Пауза"
        elif balance == 0:
            label = "Пакет закінчився"
        elif balance == 1:
            label = "Останнє оплачене заняття"
        elif balance == 2:
            label = "Залишилося два заняття"
        elif balance and pack and pack.starts_on > today:
            label = "Оплачено наперед"
        elif balance:
            label = "Оплачено"
        else:
            continue
        visit = next_dates.get(sid)
        due = deadline if first else visit if balance == 1 and not paused else None
        issues = []
        if any(not b["due"] for b in bills):
            issues.append("Рахунок без дати оплати")
        if any(b["id"] != latest[sid] for b in bills):
            issues.append("Неоплачений попередній рахунок")
        if sid in duplicates:
            issues.append("Можливе дублювання абонемента")
        if pending.get(sid):
            issues.append("Заняття без пакета")
        if active and not paused and balance and balance > 0 and not visit:
            issues.append("Є оплачені заняття без розкладу")
        if active and pack and not paused and balance is not None and balance <= 0 and not bills:
            if pack.auto_renew and rules[sid] == "last_lesson":
                issues.append("Перевірити автопродовження · немає рахунку")
            else:
                issues.append("Узгодити продовження · немає рахунку")
        student = students.get(sid) or crm.scoped_get(db, Student, org, sid)
        name = " ".join(filter(None, [student.first_name, student.last_name]))
        task = (f"invoice/{first['id']}/{stage[0] if stage else 'open'}" if first
                else f"visit/{pack.id if pack else None}/{balance}")
        events = history[sid]
        last = events[0] if events else None
        follow = None
        if last:
            previous = last["task"].split("/")
            same = previous[:2] == task.split("/")[:2]
            # Respect a promised date on a successor, but a casual call on the
            # previous pack must not silence the first notice of a new bill.
            promised = (last["outcome"] in ("promise", "retry") and pack and pack.renewal_of_id
                        and previous[:2] == ["visit", str(pack.renewal_of_id)])
            if same or (promised and (not first or invoice_packs[first["id"]] == pack.id)):
                follow = last["follow_on"]
        if follow and follow < today and (first or low):
            issues.append("Пропущено повторний контакт")
        urgent = overdue or debt or bool(deadline and deadline <= today)
        waiting = bool(follow and follow > today and (not urgent or last["outcome"] in ("promise", "retry")))
        states[sid] = dict(label=label, balance=balance, due=due, visit=visit, overdue=overdue,
                           open_count=len(bills), amount=sum(i["amount"] for i in bills), waiting=waiting)
        if issues:
            checks.append(dict(student_id=sid, name=name, reasons=issues,
                               plan_id=pack.plan_id if pack else None, payment_id=first["id"] if first else None,
                               renew_id=pack.id if active and not paused and not bills and pack and balance is not None
                               and balance <= 0 and sid not in duplicates and hardening._subscription_used_units(
                                   db, org, pack.id) >= pack.lessons_included else None))
        # Future invoices remain visible in the registry. Start outreach three
        # days before the deadline, or earlier for actual debt or missing dates.
        if not (debt or sid in pending or (first and (stage or not deadline or follow or (low and balance in (1, 2))))
                or (low and not first)):
            continue
        contact = crm._primary_contact_for_student(db, org, sid)
        rows.append(dict(student_id=sid, name=name,
            contact=contact.full_name if contact else None, phone=contact.phone if contact else None,
            task=task, label="Повторний контакт" if follow and follow <= today and not urgent else label,
            due=due, follow=follow, waiting=waiting, balance=balance, pending=pending.get(sid, 0),
            history=events[:10], invoices=bills))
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
    # A usage without the corresponding mark is a review item, never a reason
    # to automatically reverse a historical receipt or create another debt.
    unmatched = db.execute(select(Student.first_name, Student.last_name, LessonSession.starts_at, LessonSession.id)
        .select_from(SubscriptionUsage).join(Student, Student.id == SubscriptionUsage.student_id)
        .join(LessonSession, LessonSession.id == SubscriptionUsage.session_id)
        .outerjoin(Attendance, (Attendance.id == SubscriptionUsage.attendance_id) &
                   (Attendance.student_id == Student.id) & (Attendance.session_id == LessonSession.id)
                   & (Attendance.organization_id == org))
        .where(SubscriptionUsage.organization_id == org, Student.organization_id == org,
               LessonSession.organization_id == org, Attendance.id.is_(None))).all()
    return dict(rows=sorted(rows, key=lambda r: (r["waiting"], r["balance"] or 0, r["name"])),
        balances=amounts, states=states, checks=checks, today=today, review=[
            dict(name=f"{a} {b or ''}", starts_at=t, lesson_id=i, reason=reason)
            for records, reason in [(review, "Відвідування без списання"), (unmatched, "Списання без відмітки")]
            for a, b, t, i in records])


def allocate_debt(db, org, pack, remaining, actor):
    """Cover recorded visits once, oldest first across both journals."""
    sid = pack.student_id
    pending = []
    for decision, lesson, mark in db.execute(select(AttendanceDecision, LessonSession, Attendance)
            .join(LessonSession, LessonSession.id == AttendanceDecision.session_id)
            .join(Attendance, (Attendance.session_id == LessonSession.id) & (Attendance.student_id == sid))
            .where(AttendanceDecision.organization_id == org, AttendanceDecision.student_id == sid,
                   AttendanceDecision.pending_unit.is_(True), LessonSession.status == LessonStatus.COMPLETED,
                   LessonSession.organization_id == org, Attendance.organization_id == org)):
        pending.append((lesson.starts_at, lesson.id, decision, mark))
    for entry, lesson in db.execute(select(IndividualAttendance, IndividualLessonSession)
            .join(IndividualLessonSession, IndividualLessonSession.id == IndividualAttendance.session_id)
            .where(IndividualAttendance.organization_id == org, IndividualAttendance.student_id == sid,
                   IndividualAttendance.pending_unit.is_(True), IndividualLessonSession.organization_id == org,
                   IndividualLessonSession.status == "completed")):
        pending.append((lesson.starts_at, lesson.id, entry, None))
    for _, lesson_id, row, mark in sorted(pending, key=lambda item: item[:2])[:remaining]:
        row.pending_unit = False
        fields = dict(organization_id=org, subscription_id=pack.id, student_id=sid, session_id=lesson_id, units=1)
        if mark is None:
            db.add(IndividualSubscriptionUsage(**fields, source_status=row.status))
        else:
            db.add(SubscriptionUsage(**fields, attendance_id=mark.id, source_status=mark.status.value))
        crm.record_audit(db, org, "student", sid, "attendance.debt_allocated",
                         {"session_id": str(lesson_id), "subscription_id": str(pack.id)}, actor)
    db.flush()
