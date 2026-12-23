from datetime import date, timedelta

import pytest


class School:
    def __init__(self, client, count=8, allow=True):
        self.client = client
        org = client.post("/organizations", json={"name": "School", "slug": "school"}).json()
        self.headers = {"X-Organization-Id": org["id"]}
        self.sid = self.post("/students", first_name="Оля")["id"]
        client.patch(f"/students/{self.sid}/crm-status", headers=self.headers, json={"crm_status":"waiting_for_group"})
        self.group = self.post("/groups/form", name="Group", capacity=6, student_ids=[self.sid])["group"]["id"]
        self.plan = self.post("/subscription-plans", name="Тест", price_minor=250000,
            lessons_included=count, period_days=30, allow_debt=allow, absent_rule="choice")["id"]

    def post(self, url, **body):
        result = self.client.post(url, headers=self.headers, json=body)
        assert result.is_success, result.text
        return result.json()

    def get(self, url="/billing/control"):
        result = self.client.get(url, headers=self.headers)
        assert result.is_success, result.text
        return result.json()

    def charge(self, auto=True):
        return self.post("/billing/charges", student_id=self.sid, plan_id=self.plan, group_id=self.group,
            starts_on=date.today().isoformat(), due_date=date.today().isoformat(), auto_renew=auto)["payment"]["id"]

    def pay(self, pid, amount=250000):
        return self.post(f"/payments/{pid}/receipts", amount_minor=amount, method="cash")

    def lesson(self, offset):
        return self.post("/lesson-sessions", group_id=self.group,
            starts_at=f"{date.today()+timedelta(days=offset)}T16:00:00+02:00")["id"]

    def mark(self, lid, status="present", consume=None, code=200, reason=None):
        result = self.client.put(f"/lesson-sessions/{lid}/attendance", headers=self.headers,
            json={"items":[{"student_id":self.sid, "status":status, "consume_lesson":consume}], "override_reason":reason})
        assert result.status_code == code, result.text
        if code == 200:
            return result.json()[0]

    def balance(self):
        value = self.get()["balances"][self.sid]
        student = self.get("/workspace/students/page")["items"][0]
        assert student["billing"]["total_remaining_lessons"] == value
        return value


@pytest.mark.parametrize("count", [6, 8, 12])
def test_full_payment_has_no_rounding_loss(client, count):
    s = School(client, count)
    pid = s.charge()
    s.pay(pid, 125000)
    assert s.balance() == count // 2
    s.pay(pid, 125000)
    assert s.balance() == count


def test_late_payment_and_no_pack(client):
    s = School(client, allow=False)
    assert s.mark(s.lesson(1))["pending_unit"]
    assert s.balance() == -1
    pid = s.charge()
    assert s.balance() == -1
    s.pay(pid)
    assert s.balance() == 7
    assert s.get()["rows"] == []


def test_debt_limit_and_exceptions(client):
    s = School(client)
    s.mark(s.lesson(1))
    s.mark(s.lesson(2))
    third = s.lesson(3)
    s.mark(third, code=409)
    assert s.balance() == -2
    s.mark(third, reason="Погоджено")
    assert s.balance() == -3
    s.mark(third, "excused")
    assert s.balance() == -2
    s.pay(s.charge())
    assert s.balance() == 6


def test_reminder_stages_and_repeat_save(client, legacy_invoices):
    s = School(client, 3)
    s.pay(s.charge())
    a,b,c,d = [s.lesson(i) for i in range(1,5)]
    s.mark(a)
    task = s.get()["rows"][0]
    assert task["balance"] == 2
    s.post("/billing/contact", student_id=s.sid, task=task["task"], outcome="promise",
           follow_on=str(date.today()+timedelta(days=1)))
    assert s.get()["rows"][0]["waiting"]
    s.mark(b)
    assert s.balance() == 1
    s.mark(c)
    assert s.get()["rows"][0]["waiting"]
    payments = s.get("/payments")
    assert len(payments) == 2
    s.mark(c)
    assert [p["id"] for p in s.get("/payments")] == [p["id"] for p in payments]
    pid = next(p["id"] for p in payments if p["status"] == "pending")
    s.pay(pid)
    assert not s.get()["rows"]
    s.mark(c, "excused")
    assert s.balance() == 4
    assert len(s.get("/payments")) == 2


def test_choice_and_historical_correction(client, legacy_invoices):
    s = School(client, 2)
    s.pay(s.charge())
    a,b,c = [s.lesson(i) for i in range(1,4)]
    s.mark(a, "absent", True)
    assert s.get(f"/lesson-sessions/{a}/attendance")[0]["consume_lesson"]
    s.mark(a, "absent", False)
    assert s.balance() == 2
    s.mark(a)
    s.mark(b)
    s.mark(c)
    assert s.balance() == -1
    s.mark(b, "excused")
    assert next(p["due_date"] for p in s.get("/payments") if p["status"] == "pending") is None
    assert s.balance() == 0
    assert len(s.get("/payments")) == 2


def test_manual_exhaustion_and_no_invented_due_date(client):
    s = School(client, 1)
    s.pay(s.charge(False))
    s.mark(s.lesson(1))
    assert s.get()["states"][s.sid]["balance"] == 0
    assert len(s.get("/payments")) == 1


def test_schedule_after_renewal(client, legacy_invoices):
    s = School(client, 2)
    s.pay(s.charge())
    s.mark(s.lesson(1))
    s.mark(s.lesson(2))
    def deadline():
        return next(p["due_date"] for p in s.get("/payments") if p["status"] == "pending")
    assert deadline() is None
    s.lesson(5)
    s.post("/billing/renewals/run")
    assert deadline() == str(date.today() + timedelta(days=5))


def test_transfer_keeps_remaining_units(client):
    s = School(client)
    s.pay(s.charge())
    s.mark(s.lesson(1))
    new = s.post("/groups", name="New Group", capacity=6)
    s.post(f"/students/{s.sid}/transfer", to_group_id=new["id"], started_at=str(date.today()+timedelta(days=2)))
    s.group = new["id"]
    assert not s.mark(s.lesson(3))["pending_unit"]
    assert s.balance() == 6


def test_invoice_follow_up_survives_reminder_stage_suppression(client, legacy_invoices):
    school = School(client)
    today = date.fromisoformat(school.get()["today"])
    invoice = school.post("/payments", student_id=school.sid, amount_minor=250000, due_date=str(today))
    task = school.get()["rows"][0]["task"]
    follow_on = str(today + timedelta(days=2))
    school.post("/billing/contact", student_id=school.sid, task=task, outcome="promise", follow_on=follow_on)
    school.post(f"/payments/{invoice['id']}/reminders", stage="due_today")

    assert school.get("/payment-reminders") == []
    row = school.get()["rows"][0]
    assert row["invoices"][0]["id"] == invoice["id"]
    assert row["follow"] == follow_on
    assert row["waiting"]

    school.pay(invoice["id"])
    assert school.get()["rows"] == []


def test_weekly_student_is_expected_and_billed_only_in_selected_slot(client):
    from datetime import datetime

    from app.services.weekly_attendance import lesson_local_start
    from zoneinfo import ZoneInfo

    school = School(client, count=1)
    classmate = school.post("/students", first_name="Лев")["id"]
    school.post("/enrollments", student_id=classmate, group_id=school.group)
    zone = ZoneInfo("Europe/Kyiv")
    today = datetime.now(zone).date()
    first = today + timedelta(days=1)
    other = first + timedelta(days=2)
    next_week = first + timedelta(weeks=1)
    weekly = school.post("/group-schedules", group_id=school.group, weekday=first.weekday(), start_time="16:00")
    school.post("/group-schedules", group_id=school.group, weekday=first.weekday(), start_time="18:00")
    school.post("/group-schedules", group_id=school.group, weekday=other.weekday(), start_time="16:00")

    setting = f"/groups/{school.group}/members/{school.sid}/weekly-schedule"
    response = client.put(setting, headers=school.headers, json={"schedule_id": weekly["id"]})
    assert response.status_code == 204, response.text
    member = next(row for row in school.get(f"/groups/{school.group}/detail")["members"] if row["student_id"] == school.sid)
    assert member["weekly_weekday"] == first.weekday()
    assert member["weekly_start_time"].startswith("16:00")

    charge = school.post("/billing/charges", student_id=school.sid, plan_id=school.plan, group_id=school.group,
                         starts_on=today.isoformat(), auto_renew=True)
    assert charge["subscription"]["starts_on"] == first.isoformat()
    school.pay(charge["payment"]["id"])
    lessons = {
        lesson_local_start(datetime.fromisoformat(row["starts_at"]), zone).strftime("%Y-%m-%d %H:%M"): row["id"]
        for row in school.get(f"/lesson-sessions?group_id={school.group}")
    }
    on_slot = lessons[f"{first} 16:00"]
    other_slot = lessons[f"{first} 18:00"]
    other_day = lessons[f"{other} 16:00"]

    def roster(lesson_id):
        return {row["student_id"] for row in school.get(f"/groups/{school.group}/roster?lesson_id={lesson_id}")}

    def mark(lesson_id, students):
        return client.put(f"/lesson-sessions/{lesson_id}/attendance", headers=school.headers, json={
            "items": [{"student_id": sid, "status": status} for sid, status in students],
            "override_reason": "Test clock",
        })

    assert roster(on_slot) == {school.sid, classmate}
    assert roster(other_slot) == roster(other_day) == {classmate}
    assert mark(other_day, [(school.sid, "present")]).status_code == 409
    assert mark(other_day, [(classmate, "excused")]).status_code == 200
    assert school.get()["balances"][school.sid] == 1
    for _ in range(2):
        result = mark(on_slot, [(school.sid, "present"), (classmate, "excused")])
        assert result.status_code == 200, result.text
    assert school.get()["balances"][school.sid] == 0
    invoices = school.get(f"/payments?student_id={school.sid}")
    assert len(invoices) == 1
    assert invoices[0]["status"] == "paid"


def test_finalizing_partial_roster_checks_debt_for_earlier_marks(client):
    school = School(client)
    school.mark(school.lesson(1))
    school.mark(school.lesson(2))
    classmate = school.post("/students", first_name="Лев")["id"]
    school.post("/enrollments", student_id=classmate, group_id=school.group)
    third = school.lesson(3)
    assert school.mark(third)["pending_unit"] is False

    response = client.put(f"/lesson-sessions/{third}/attendance", headers=school.headers, json={
        "items": [{"student_id": classmate, "status": "excused"}],
    })
    assert response.status_code == 409, response.text
    assert school.get()["balances"][school.sid] == -2
    assert [row["student_id"] for row in school.get(f"/lesson-sessions/{third}/attendance")] == [school.sid]


def test_finished_pack_is_reviewed_without_silent_rebilling(client, legacy_invoices):
    school = School(client, 1)
    school.pay(school.charge(False))
    school.mark(school.lesson(1))
    previous = school.get("/student-subscriptions")[0]["id"]
    enabled = client.patch(f"/student-subscriptions/{previous}/auto-renew",
                           headers=school.headers, json={"auto_renew": True})
    assert enabled.is_success
    school.lesson(3)
    school.post("/billing/renewals/run")
    control = school.get()
    assert control["states"][school.sid]["label"] == "Пакет закінчився"
    assert control["checks"][0]["renew_id"] == previous
    assert len(school.get("/payments")) == 1
    body = dict(student_id=school.sid, plan_id=school.plan, group_id=school.group,
                starts_on=control["today"], auto_renew=True, reviewed_subscription_id=previous)
    result = school.post("/billing/charges", **body)
    assert result["subscription"]["renewal_of_id"] == previous
    assert result["payment"]["status"] == "pending"
    assert client.post("/billing/charges", headers=school.headers, json=body).status_code == 409
    assert len(school.get("/payments")) == 2
    assert school.get()["states"][school.sid]["open_count"] == 1


def test_new_invoice_does_not_inherit_routine_call(client, legacy_invoices):
    school = School(client, 2)
    school.pay(school.charge())
    a, b, _ = [school.lesson(i) for i in (1, 2, 3)]
    school.mark(a)
    school.post("/billing/contact", student_id=school.sid, task=school.get()["rows"][0]["task"], outcome="called")
    assert school.get()["rows"][0]["waiting"]
    school.mark(b)
    control = school.get()
    assert not control["rows"][0]["waiting"]
    assert control["rows"][0]["label"] == "Оплата наближається"
    assert control["states"][school.sid]["balance"] == 0


def test_unpaid_pack_is_not_an_exhausted_paid_pack(client):
    school = School(client)
    today = date.fromisoformat(school.get()["today"])
    result = school.post("/billing/charges", student_id=school.sid, plan_id=school.plan,
                         group_id=school.group, starts_on=str(today), due_date=str(today + timedelta(days=6)))
    control = school.get()
    assert not control["rows"]
    assert control["states"][school.sid]["last"] is None
    assert school.balance() == 0
    school.pay(result["payment"]["id"], 125000)
    assert school.balance() == 4


def test_older_debt_survives_new_receipt_and_is_counted_once(client, legacy_invoices):
    school = School(client)
    today = date.fromisoformat(school.get()["today"])
    old = school.post("/payments", student_id=school.sid, amount_minor=200000, due_date=str(today-timedelta(days=1)))
    school.pay(school.post("/payments", student_id=school.sid, amount_minor=250000)["id"])
    control = school.get()
    assert control["states"][school.sid]["overdue"]
    assert control["checks"][0]["payment_id"] == old["id"]
    assert school.get("/payments/page?overdue=true")["items"][0]["id"] == old["id"]
    report = school.get("/reports/overview")["payments"]
    assert report["pending_minor"] == report["overdue_minor"] == 200000
    assert report["pending_count"] == report["overdue_count"] == 1
