"""A student's paid visits form one balance across groups and individual lessons."""
from collections import defaultdict
from uuid import UUID

from fastapi import HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select

from app.models.core import (
    Payment, PaymentMethod, PaymentStatus, PaymentTransaction, Student, StudentStatus,
    StudentSubscription, SubscriptionPlan, SubscriptionStatus,
)
from app.services import billing_service, crm, hardening, lesson_control, tariff_hardening


class TopUp(BaseModel):
    student_id: UUID
    plan_id: UUID
    request_id: UUID
    price_minor: int = Field(gt=0)
    lessons: int = Field(gt=0)
    amount_minor: int = Field(gt=0)
    method: PaymentMethod


def top_up(db, org, data, actor):
    # The receipt is the idempotency key. The only commit is in add_payment_receipt.
    student = db.scalar(select(Student).where(Student.organization_id == org,
                         Student.id == data.student_id).with_for_update())
    if not student:
        raise HTTPException(404, "Учня не знайдено")
    previous = db.execute(select(PaymentTransaction, StudentSubscription)
        .join(Payment, Payment.id == PaymentTransaction.payment_id)
        .join(StudentSubscription, StudentSubscription.id == Payment.subscription_id)
        .where(PaymentTransaction.id == data.request_id, PaymentTransaction.organization_id == org,
               Payment.organization_id == org, StudentSubscription.organization_id == org)).first()
    if previous:
        receipt, pack = previous
        if (receipt.student_id == student.id and receipt.kind == "payment" and receipt.method == data.method.value
                and receipt.amount_minor == data.amount_minor and pack.plan_id == data.plan_id):
            return {"payment_id": receipt.payment_id}
        raise HTTPException(409, "Цю операцію вже записано з іншими даними")
    plan = crm.scoped_get(db, SubscriptionPlan, org, data.plan_id)
    if (not plan.is_active or plan.price_minor != data.price_minor or plan.lessons_included != data.lessons
            or student.student_status != StudentStatus.ACTIVE):
        raise HTTPException(409, "Перевірте актуальний тариф і статус учня")
    if data.amount_minor > plan.price_minor:
        raise HTTPException(422, "Сума перевищує ціну пакета")
    # Carry forward partial receipts for the same terms, including fractional units.
    payment = None
    for candidate in db.scalars(select(Payment).join(StudentSubscription,
            StudentSubscription.id == Payment.subscription_id).where(
            Payment.organization_id == org, Payment.student_id == student.id,
            Payment.status == PaymentStatus.PENDING, StudentSubscription.organization_id == org,
            StudentSubscription.student_id == student.id, StudentSubscription.plan_id == plan.id,
            StudentSubscription.lessons_included == data.lessons,
            StudentSubscription.status.in_([SubscriptionStatus.ACTIVE, SubscriptionStatus.EXPIRED]))
            .order_by(Payment.created_at, Payment.id)):
        totals = billing_service.payment_financials(db, org, candidate)
        if (totals["adjusted_amount_minor"] == plan.price_minor and totals["net_paid_minor"] > 0
                and totals["balance_minor"] >= data.amount_minor and not totals["refunded_minor"]):
            payment = candidate
            break
    if payment is None:
        pack = StudentSubscription(organization_id=org, student_id=student.id, plan_id=plan.id,
            starts_on=hardening.organization_today(db, org), price_minor=plan.price_minor,
            lessons_included=data.lessons, auto_renew=False,
            lesson_unit_price_minor=billing_service._lesson_unit_price(plan.price_minor, data.lessons))
        db.add(pack)
        db.flush()
        tariff_hardening.create_snapshot(db, org, pack, plan)
        payment = Payment(organization_id=org, student_id=student.id, subscription_id=pack.id,
            amount_minor=plan.price_minor, currency=crm.require_organization(db, org).currency, note=plan.name)
        db.add(payment)
        db.flush()
        crm.record_audit(db, org, "student", student.id, "payment.created",
            {"payment_id": str(payment.id), "subscription_id": str(pack.id),
             "plan_id": str(plan.id), "amount_minor": plan.price_minor}, actor)
    billing_service.add_payment_receipt(db, org, payment.id, data.amount_minor, data.method,
                                        actor_user_id=actor, receipt_id=data.request_id)
    return {"payment_id": payment.id}


def overview(db, org):
    """One row per student. Pending invoices are neither receipts nor reminders."""
    students = {s.id: s for s in db.scalars(select(Student).where(Student.organization_id == org,
        (Student.student_status == StudentStatus.ACTIVE) | Student.id.in_(
            select(Payment.student_id).where(Payment.organization_id == org))))}
    ids = list(students)
    amounts = lesson_control.balances(db, org, ids)
    transactions = defaultdict(list)
    for entry in db.scalars(select(PaymentTransaction).where(
            PaymentTransaction.organization_id == org, PaymentTransaction.student_id.in_(ids))
            .order_by(PaymentTransaction.occurred_at, PaymentTransaction.id)):
        transactions[entry.payment_id].append(entry)
    latest = {}
    for payment, pack in db.execute(select(Payment, StudentSubscription).outerjoin(StudentSubscription,
            (StudentSubscription.id == Payment.subscription_id) & (StudentSubscription.organization_id == org)
            & (StudentSubscription.student_id == Payment.student_id)).where(
            Payment.organization_id == org, Payment.student_id.in_(ids), Payment.status != PaymentStatus.CANCELLED)):
        sid = payment.student_id
        included = pack.lessons_included if pack else None
        plan_id = pack.plan_id if pack else None
        rows = transactions[payment.id]
        charge, net = payment.amount_minor, 0
        receipts = []
        if not rows and payment.status == PaymentStatus.PAID:
            receipts.append((payment.paid_at or payment.created_at, charge, included))
        for row in rows:
            if row.kind == "payment":
                units = lesson_control.paid_units
                count = units(included, net + row.amount_minor, charge) - units(included, net, charge)
                receipts.append((row.occurred_at, row.amount_minor, count if included else None))
                net += row.amount_minor
            elif row.kind == "refund":
                net -= row.amount_minor
            elif row.kind == "adjustment_increase":
                charge += row.amount_minor
            elif row.kind == "adjustment_decrease":
                charge -= row.amount_minor
        for when, amount, count in receipts:
            if sid not in latest or when >= latest[sid][0]:
                latest[sid] = (when, dict(amount=amount, units=count, plan_id=plan_id, payment_id=payment.id,
                                          refunded=any(r.kind == "refund" for r in rows)))
    states = {}
    for sid, student in students.items():
        amounts.setdefault(sid, 0)
        states[sid] = dict(name=" ".join(filter(None, [student.first_name, student.last_name])),
            active=student.student_status == StudentStatus.ACTIVE, balance=amounts[sid],
            last=latest[sid][1] if sid in latest else None)
    return dict(states=states, balances=amounts, today=hardening.organization_today(db, org),
                rows=[], checks=[], review=[])


def history(db, org, sid):
    from app.models.core import Attendance, LessonSession, LessonStatus, SubscriptionUsage
    from app.models.hardening import IndividualAttendance, IndividualLessonSession, IndividualSubscriptionUsage
    from app.models.hardening_extensions import AttendanceDecision

    crm.scoped_get(db, Student, org, sid)
    events = []
    for payment in db.scalars(select(Payment).where(Payment.organization_id == org, Payment.student_id == sid)):
        transactions = billing_service.payment_financials(db, org, payment)["transactions"]
        for t in transactions:
            events.append(dict(at=t.occurred_at, kind=t.kind, amount=t.amount_minor, payment=payment.id))
        if not transactions and payment.status == PaymentStatus.PAID:
            events.append(dict(at=payment.paid_at or payment.created_at, kind="payment",
                               amount=payment.amount_minor, payment=payment.id))
    for usage, lessons in [(SubscriptionUsage, LessonSession), (IndividualSubscriptionUsage, IndividualLessonSession)]:
        for at, units, source in db.execute(select(lessons.starts_at, usage.units, usage.source_status)
                .join(usage, usage.session_id == lessons.id).where(lessons.organization_id == org,
                    usage.organization_id == org, usage.student_id == sid)):
            events.append(dict(at=at, kind="visit", units=units, source=source))
    for mark, lessons, completed in [(AttendanceDecision, LessonSession, LessonStatus.COMPLETED),
                                      (IndividualAttendance, IndividualLessonSession, "completed")]:
        for at in db.scalars(select(lessons.starts_at).join(mark, mark.session_id == lessons.id)
                .where(lessons.organization_id == org, lessons.status == completed, mark.organization_id == org,
                       mark.student_id == sid, mark.pending_unit.is_(True))):
            events.append(dict(at=at, kind="visit", units=1))
    return sorted(events, key=lambda e: e["at"], reverse=True)
