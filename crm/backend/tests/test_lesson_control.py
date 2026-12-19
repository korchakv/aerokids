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


def test_reminder_stages_and_repeat_save(client):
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


def test_choice_and_historical_correction(client):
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
    assert s.get()["rows"][0]["balance"] == 0
    assert len(s.get("/payments")) == 1


def test_schedule_after_renewal(client):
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


def test_invoice_follow_up_survives_reminder_stage_suppression(client):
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
