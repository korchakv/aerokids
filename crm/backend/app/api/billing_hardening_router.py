from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.api.deps import OrgAccess, get_db, get_org_access
from app.models.core import StaffRole, StudentSubscription
from app.schemas import (
    BillingRenewalResult,
    BillingRenewalRun,
    PaymentReminderCandidate,
    SubscriptionPauseCreate,
    SubscriptionPauseRead,
    SubscriptionResumeCreate,
    StudentSubscriptionRead,
)
from app.services import billing_hardening, crm, hardening


router = APIRouter()


def _require_finance(access: OrgAccess = Depends(get_org_access), db: Session = Depends(get_db)) -> OrgAccess:
    if not hardening.has_capability(db, access.organization_id, access.user_id, access.role, "finance.manage"):
        raise HTTPException(status_code=403, detail="Недостатньо прав для фінансової дії")
    return access


def _require_finance_view(access: OrgAccess = Depends(get_org_access), db: Session = Depends(get_db)) -> OrgAccess:
    if not hardening.has_capability(db, access.organization_id, access.user_id, access.role, "finance.view"):
        raise HTTPException(status_code=403, detail="Недостатньо прав для перегляду фінансів")
    return access


@router.post("/billing/renewals/run", response_model=BillingRenewalResult)
def run_billing_renewals(
    data: BillingRenewalRun,
    access: OrgAccess = Depends(_require_finance),
    db: Session = Depends(get_db),
):
    return billing_hardening.run_renewals(
        db,
        access.organization_id,
        data.through_date,
        access.user_id,
    )


@router.get("/payment-reminders", response_model=list[PaymentReminderCandidate])
def payment_reminders(
    access: OrgAccess = Depends(_require_finance_view),
    db: Session = Depends(get_db),
):
    return billing_hardening.reminder_queue(db, access.organization_id)


@router.post(
    "/student-subscriptions/{subscription_id}/pause",
    response_model=SubscriptionPauseRead,
    status_code=201,
)
def pause_subscription(
    subscription_id: UUID,
    data: SubscriptionPauseCreate,
    access: OrgAccess = Depends(_require_finance),
    db: Session = Depends(get_db),
):
    return billing_hardening.pause_subscription(
        db,
        access.organization_id,
        subscription_id,
        data.starts_on,
        data.resume_on,
        data.note,
        access.user_id,
    )


@router.post("/student-subscriptions/{subscription_id}/resume", response_model=StudentSubscriptionRead)
def resume_subscription(
    subscription_id: UUID,
    data: SubscriptionResumeCreate,
    access: OrgAccess = Depends(_require_finance),
    db: Session = Depends(get_db),
):
    subscription = crm.scoped_get(db, StudentSubscription, access.organization_id, subscription_id)
    resume_on = data.resumes_on or hardening.organization_today(db, access.organization_id)
    return crm.resume_subscription(
        db,
        access.organization_id,
        subscription.id,
        resume_on,
        access.user_id,
    )


from datetime import date, timedelta
from typing import Literal
from pydantic import BaseModel, Field
from sqlalchemy import select
from app.models.core import BillingContact, Student
from app.services.lesson_control import control


class ContactResult(BaseModel):
    student_id: UUID
    task: str = Field(max_length=180)
    outcome: Literal["called", "message", "promise", "retry", "missed", "pause", "stop"]
    follow_on: date | None = None


@router.get("/billing/control")
def billing_control(access: OrgAccess = Depends(_require_finance_view), db: Session = Depends(get_db)):
    return control(db, access.organization_id)


@router.post("/billing/contact")
def billing_contact(data: ContactResult, access: OrgAccess = Depends(_require_finance), db: Session = Depends(get_db)):
    org = access.organization_id
    db.scalar(select(Student.id).where(Student.organization_id == org, Student.id == data.student_id).with_for_update())
    snapshot = control(db, org)
    row = next((r for r in snapshot["rows"] if r["student_id"] == data.student_id and r["task"] == data.task), None)
    if not row or row["waiting"]:
        raise HTTPException(409, "Завдання вже змінилося. Оновіть список.")
    today = snapshot["today"]
    if data.outcome in ("promise", "retry") and not data.follow_on:
        raise HTTPException(422, "Вкажіть дату наступного контакту")
    follow = data.follow_on or today + timedelta(days={"missed": 1, "pause": 14, "stop": 30}.get(data.outcome, 3))
    if follow < today:
        raise HTTPException(422, "Дата не може бути в минулому")
    db.add(BillingContact(organization_id=org, student_id=data.student_id, actor_id=access.user_id,
        task=data.task, outcome=data.outcome, follow_on=follow))
    crm.record_audit(db, org, "student", data.student_id, "billing.contact",
        {"task": data.task, "outcome": data.outcome, "follow_on": follow.isoformat()}, access.user_id)
    db.commit()
    return {"ok": True}


from app.services.visit_billing import TopUp, top_up


@router.post("/billing/top-ups")
def record_top_up(data: TopUp, access: OrgAccess = Depends(_require_finance), db: Session = Depends(get_db)):
    return top_up(db, access.organization_id, data, access.user_id)


@router.get("/billing/visits/{student_id}")
def visit_history(student_id: UUID, access: OrgAccess = Depends(_require_finance_view), db: Session = Depends(get_db)):
    from app.services.visit_billing import history
    return history(db, access.organization_id, student_id)
