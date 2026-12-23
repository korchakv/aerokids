from datetime import date, timedelta
from uuid import uuid4

from test_lesson_control import School
from test_personal_schedule import setup_calendar


def request(s, amount=250000, count=8):
    return dict(student_id=s.sid, plan_id=s.plan, request_id=str(uuid4()),
                amount_minor=amount, price_minor=250000, lessons=count, method="cash")


def test_partial_receipts_retries_and_prepayment(client):
    s = School(client)
    body = request(s, 125000)
    pid = s.post("/billing/top-ups", **body)["payment_id"]
    assert s.post("/billing/top-ups", **body)["payment_id"] == pid
    assert s.balance() == 4
    assert s.post("/billing/top-ups", **request(s, 125000))["payment_id"] == pid
    assert s.balance() == 8
    assert s.get()["states"][s.sid]["last"]["units"] == 4
    s.post("/billing/top-ups", **request(s))
    assert s.balance() == 16
    assert len(s.get("/payments")) == 2
    assert all(p["due_date"] is None for p in s.get("/payments"))
    assert all(not p["auto_renew"] and p["ends_on"] is None for p in s.get("/student-subscriptions"))
    assert len(s.get("/billing/visits/" + s.sid)) == 3


def test_only_actual_visits_across_journals(client):
    s = School(client)
    s.mark(s.lesson(1), "absent", True)
    s.mark(s.lesson(2), "excused")
    a = s.lesson(3)
    s.mark(a, "late")
    s.mark(a, "late")
    assert s.balance() == -1
    s.mark(s.lesson(4))
    s.post("/billing/top-ups", **request(s))
    assert s.balance() == 6
    s.mark(a, "absent")
    assert s.balance() == 7
    lid = s.post("/individual-lessons", student_id=s.sid, duration_minutes=60,
                 starts_at=f"{date.today()+timedelta(days=5)}T15:00:00+02:00")["id"]
    for status, count in [("late", 6), ("present", 6), ("absent", 7)]:
        result = client.put(f"/individual-lessons/{lid}/attendance", headers=s.headers,
                            json=dict(status=status, consume_lesson=True))
        assert result.is_success, result.text
        assert s.balance() == count
    assert len(s.get("/billing/visits/" + s.sid)) == 2


def test_unpaid_invoices_no_deadlines_no_automatic_renewals(client):
    s = School(client, 1)
    pid = s.charge()
    assert s.get()["states"][s.sid]["last"] is None
    assert s.get("/payment-reminders") == []
    s.pay(pid)
    s.mark(s.lesson(50))
    assert s.balance() == 0
    assert s.post("/billing/renewals/run", through_date=str(date.today()+timedelta(days=90)))["created_subscriptions"] == 0
    assert len(s.get("/payments")) == 1
    s.mark(s.lesson(51))
    assert s.balance() == -1
    s.post("/billing/top-ups", **request(s, count=1))
    assert s.balance() == 0
    assert len(s.get("/payments")) == 2


def test_paid_units_across_two_groups_without_calendar_fee(client):
    s = setup_calendar(client, 2)
    assert s.change(s.slots[:2]).is_success
    a, b = s.visits()[:2]
    s.post("/billing/top-ups", **request(s, count=2))
    assert not s.mark(a["id"])["pending_unit"]
    assert not s.mark(b["id"])["pending_unit"]
    assert s.balance() == 0
    assert len(s.get("/payments")) == 1


def test_reject_stale_price_excess_and_foreign_student(client):
    s = School(client)
    for changes in [dict(price_minor=100), dict(amount_minor=300000), dict(lessons=10)]:
        r = client.post("/billing/top-ups", headers=s.headers, json=request(s) | changes)
        assert r.status_code in (409, 422)
    org = client.post("/organizations", json={"name":"Other", "slug":"other"}).json()
    headers = {"X-Organization-Id": org["id"]}
    assert client.post("/billing/top-ups", headers=headers, json=request(s)).status_code == 404
    assert client.get("/billing/visits/"+s.sid, headers=headers).status_code == 404
    assert client.get("/billing/control", headers=headers).json()["states"] == {}
    assert s.get("/payments") == []


def test_trial_is_free_even_when_student_already_paid(client):
    from uuid import UUID
    from app.db.session import engine
    from app.models.core import TrialLesson, LessonSession
    from sqlalchemy.orm import Session
    s = School(client)
    s.post("/billing/top-ups", **request(s))
    lesson_id = s.lesson(1)
    with Session(engine) as db:
        lesson = db.get(LessonSession, UUID(lesson_id))
        db.add(TrialLesson(organization_id=lesson.organization_id, student_id=UUID(s.sid),
                           lesson_session_id=lesson.id, starts_at=lesson.starts_at))
        db.commit()
    s.mark(lesson_id)
    assert s.balance() == 8


def test_refund_recalculates_units_without_touching_attendance(client):
    s = School(client)
    pid = s.post("/billing/top-ups", **request(s))["payment_id"]
    lesson = s.lesson(2)
    s.mark(lesson)
    s.post(f"/payments/{pid}/refunds", amount_minor=125000, note="Повернення")
    assert s.balance() == 3
    assert s.get()["states"][s.sid]["last"]["refunded"]
    assert s.get(f"/lesson-sessions/{lesson}/attendance")[0]["consume_lesson"]
