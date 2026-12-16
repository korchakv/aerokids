from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo


def test_student_registry_includes_paid_lesson_and_next_payment_summary(client):
    organization = client.post("/organizations", json={
        "name": "Student Billing School",
        "slug": "student-billing-school",
    })
    assert organization.status_code == 201, organization.text
    headers = {"X-Organization-Id": organization.json()["id"]}

    student = client.post("/students", headers=headers, json={
        "first_name": "Олена",
        "age_at_inquiry": 10,
    })
    assert student.status_code == 201, student.text
    student_id = student.json()["id"]
    active = client.patch(f"/students/{student_id}/status", headers=headers, json={"student_status": "active"})
    assert active.status_code == 200, active.text

    plan = client.post("/subscription-plans", headers=headers, json={
        "name": "8 занять",
        "price_minor": 200000,
        "period_days": 30,
        "lessons_included": 8,
    })
    assert plan.status_code == 201, plan.text

    due_date = "2099-10-15"
    charge = client.post("/billing/charges", headers=headers, json={
        "student_id": student_id,
        "plan_id": plan.json()["id"],
        "starts_on": date.today().isoformat(),
        "due_date": due_date,
    })
    assert charge.status_code == 201, charge.text

    page = client.get("/workspace/students/page", headers=headers)
    assert page.status_code == 200, page.text
    row = next(item for item in page.json()["items"] if item["student_id"] == student_id)
    assert row["billing"] == {
        "paid_lessons": 0,
        "lessons_used": 0,
        "lessons_included": 8,
        "subscription_starts_on": date.today().isoformat(),
        "subscription_ends_on": (date.today() + timedelta(days=29)).isoformat(),
        "subscription_status": "active",
        "previous_period": None,
        "total_paid_lessons": 0,
        "total_used_lessons": 0,
        "total_remaining_lessons": 0,
        "next_due_date": None,
    }

    paid = client.patch(f"/payments/{charge.json()['payment']['id']}/paid", headers=headers, json={"method": "cash"})
    assert paid.status_code == 200, paid.text
    page_after_payment = client.get("/workspace/students/page", headers=headers)
    row_after_payment = next(item for item in page_after_payment.json()["items"] if item["student_id"] == student_id)
    assert row_after_payment["billing"]["paid_lessons"] == 8
    assert row_after_payment["billing"]["total_paid_lessons"] == 8
    assert row_after_payment["billing"]["total_remaining_lessons"] == 8
    assert row_after_payment["billing"]["next_due_date"] is None


def test_student_registry_prefers_oldest_period_with_unused_lessons(client):
    organization = client.post("/organizations", json={
        "name": "Period History School",
        "slug": "period-history-school",
    })
    assert organization.status_code == 201, organization.text
    headers = {"X-Organization-Id": organization.json()["id"]}
    student = client.post("/students", headers=headers, json={
        "first_name": "Олександр",
        "age_at_inquiry": 11,
    })
    assert student.status_code == 201, student.text
    student_id = student.json()["id"]

    active = client.patch(
        f"/students/{student_id}/status",
        headers=headers,
        json={"student_status": "active"},
    )
    assert active.status_code == 200, active.text
    group_response = client.post("/groups", headers=headers, json={
        "name": "Period History Group",
        "capacity": 8,
    })
    assert group_response.status_code == 201, group_response.text
    group_id = group_response.json()["id"]

    plan = client.post("/subscription-plans", headers=headers, json={
        "name": "8 занять / 30 днів",
        "price_minor": 200000,
        "period_days": 30,
        "lessons_included": 8,
    })
    assert plan.status_code == 201, plan.text
    today = datetime.now(ZoneInfo("Europe/Kyiv")).date()
    old_start = today - timedelta(days=40)
    enrollment = client.post("/enrollments", headers=headers, json={
        "student_id": student_id,
        "group_id": group_id,
        "started_at": old_start.isoformat(),
    })
    assert enrollment.status_code == 201, enrollment.text
    old_session_date = old_start + timedelta(days=5)
    old_session = client.post("/lesson-sessions", headers=headers, json={
        "group_id": group_id,
        "starts_at": datetime.combine(old_session_date, time(17), tzinfo=ZoneInfo("Europe/Kyiv")).isoformat(),
    })
    assert old_session.status_code == 201, old_session.text

    old_charge = client.post("/billing/charges", headers=headers, json={
        "student_id": student_id,
        "plan_id": plan.json()["id"],
        "group_id": group_id,
        "starts_on": old_start.isoformat(),
    })
    assert old_charge.status_code == 201, old_charge.text
    old_subscription = old_charge.json()["subscription"]
    marked = client.put(
        f"/lesson-sessions/{old_session.json()['id']}/attendance",
        headers=headers,
        json={"items": [{"student_id": student_id, "status": "present"}]},
    )
    assert marked.status_code == 200, marked.text
    paid = client.patch(
        f"/payments/{old_charge.json()['payment']['id']}/paid",
        headers=headers,
        json={"method": "cash"},
    )
    assert paid.status_code == 200, paid.text

    upcoming_start = today + timedelta(days=3)
    upcoming_charge = client.post("/billing/charges", headers=headers, json={
        "student_id": student_id,
        "plan_id": plan.json()["id"],
        "group_id": group_id,
        "starts_on": upcoming_start.isoformat(),
    })
    assert upcoming_charge.status_code == 201, upcoming_charge.text
    upcoming_subscription = upcoming_charge.json()["subscription"]

    page = client.get("/workspace/students/page", headers=headers)
    assert page.status_code == 200, page.text
    row = next(item for item in page.json()["items"] if item["student_id"] == student_id)
    billing = row["billing"]
    # Even though a new pack is scheduled, the old pack still has seven
    # paid lessons and must be selected first for the next attendance.
    assert billing["subscription_starts_on"] == old_subscription["starts_on"]
    assert billing["lessons_used"] == 1
    assert billing["lessons_included"] == 8
    assert billing["previous_period"] is None
    assert billing["total_remaining_lessons"] == 7


def test_student_registry_sums_unused_lessons_from_expired_and_new_paid_packs(client):
    organization = client.post("/organizations", json={
        "name": "Carry Balance School",
        "slug": "carry-balance-school",
    })
    assert organization.status_code == 201, organization.text
    headers = {"X-Organization-Id": organization.json()["id"]}
    student = client.post("/students", headers=headers, json={"first_name": "Олександр"})
    assert student.status_code == 201, student.text
    student_id = student.json()["id"]
    activated = client.patch(
        f"/students/{student_id}/status",
        headers=headers,
        json={"student_status": "active"},
    )
    assert activated.status_code == 200, activated.text
    group = client.post("/groups", headers=headers, json={"name": "Carry Group", "capacity": 8})
    assert group.status_code == 201, group.text
    group_id = group.json()["id"]

    today = datetime.now(ZoneInfo("Europe/Kyiv")).date()
    old_start = today - timedelta(days=40)
    enrollment = client.post("/enrollments", headers=headers, json={
        "student_id": student_id,
        "group_id": group_id,
        "started_at": old_start.isoformat(),
    })
    assert enrollment.status_code == 201, enrollment.text

    plan = client.post("/subscription-plans", headers=headers, json={
        "name": "8 занять / 30 днів",
        "price_minor": 200000,
        "period_days": 30,
        "lessons_included": 8,
    })
    assert plan.status_code == 201, plan.text

    old_charge = client.post("/billing/charges", headers=headers, json={
        "student_id": student_id,
        "plan_id": plan.json()["id"],
        "group_id": group_id,
        "starts_on": old_start.isoformat(),
    })
    assert old_charge.status_code == 201, old_charge.text
    old_subscription_id = old_charge.json()["subscription"]["id"]
    old_paid = client.patch(
        f"/payments/{old_charge.json()['payment']['id']}/paid",
        headers=headers,
        json={"method": "cash"},
    )
    assert old_paid.status_code == 200, old_paid.text

    # Five lessons were attended in the old 30-day period, leaving three.
    for day_offset in range(1, 6):
        session_date = old_start + timedelta(days=day_offset)
        lesson = client.post("/lesson-sessions", headers=headers, json={
            "group_id": group_id,
            "starts_at": datetime.combine(
                session_date, time(17), tzinfo=ZoneInfo("Europe/Kyiv")
            ).isoformat(),
        })
        assert lesson.status_code == 201, lesson.text
        marked = client.put(
            f"/lesson-sessions/{lesson.json()['id']}/attendance",
            headers=headers,
            json={"items": [{"student_id": student_id, "status": "present"}]},
        )
        assert marked.status_code == 200, marked.text

    new_charge = client.post("/billing/charges", headers=headers, json={
        "student_id": student_id,
        "plan_id": plan.json()["id"],
        "group_id": group_id,
        "starts_on": today.isoformat(),
    })
    assert new_charge.status_code == 201, new_charge.text
    new_subscription_id = new_charge.json()["subscription"]["id"]
    new_paid = client.patch(
        f"/payments/{new_charge.json()['payment']['id']}/paid",
        headers=headers,
        json={"method": "cash"},
    )
    assert new_paid.status_code == 200, new_paid.text

    page = client.get("/workspace/students/page", headers=headers)
    assert page.status_code == 200, page.text
    row = next(item for item in page.json()["items"] if item["student_id"] == student_id)
    assert row["billing"]["total_paid_lessons"] == 16
    assert row["billing"]["total_used_lessons"] == 5
    assert row["billing"]["total_remaining_lessons"] == 11

    # An ordinary lesson after the old subscription's calendar end still
    # consumes the oldest carried-forward lesson before touching the new pack.
    later_date = today + timedelta(days=1)
    later = client.post("/lesson-sessions", headers=headers, json={
        "group_id": group_id,
        "starts_at": datetime.combine(
            later_date, time(17), tzinfo=ZoneInfo("Europe/Kyiv")
        ).isoformat(),
    })
    assert later.status_code == 201, later.text
    marked = client.put(
        f"/lesson-sessions/{later.json()['id']}/attendance",
        headers=headers,
        json={"items": [{"student_id": student_id, "status": "present"}]},
    )
    assert marked.status_code == 200, marked.text

    subscriptions = client.get(
        f"/student-subscriptions?student_id={student_id}",
        headers=headers,
    )
    assert subscriptions.status_code == 200, subscriptions.text
    by_id = {item["id"]: item for item in subscriptions.json()}
    assert by_id[old_subscription_id]["used_lessons"] == 6
    assert by_id[old_subscription_id]["remaining_lessons"] == 2
    assert by_id[new_subscription_id]["used_lessons"] == 0
    assert by_id[new_subscription_id]["remaining_lessons"] == 8

    refreshed = client.get("/workspace/students/page", headers=headers)
    row = next(item for item in refreshed.json()["items"] if item["student_id"] == student_id)
    assert row["billing"]["total_remaining_lessons"] == 10


def test_student_registry_sets_payment_date_to_next_lesson_when_one_remains(client):
    organization = client.post("/organizations", json={
        "name": "Next Lesson Payment School",
        "slug": "next-lesson-payment-school",
    })
    assert organization.status_code == 201, organization.text
    headers = {"X-Organization-Id": organization.json()["id"]}
    student = client.post("/students", headers=headers, json={
        "first_name": "Тест",
        "age_at_inquiry": 10,
    })
    assert student.status_code == 201, student.text
    student_id = student.json()["id"]
    activated = client.patch(
        f"/students/{student_id}/status",
        headers=headers,
        json={"student_status": "active"},
    )
    assert activated.status_code == 200, activated.text
    group = client.post("/groups", headers=headers, json={"name": "Payment Group", "capacity": 8})
    assert group.status_code == 201, group.text
    group_id = group.json()["id"]
    today = datetime.now(ZoneInfo("Europe/Kyiv")).date()
    enrollment = client.post("/enrollments", headers=headers, json={
        "student_id": student_id,
        "group_id": group_id,
        "started_at": (today - timedelta(days=20)).isoformat(),
    })
    assert enrollment.status_code == 201, enrollment.text
    plan = client.post("/subscription-plans", headers=headers, json={
        "name": "8 занять",
        "price_minor": 200000,
        "period_days": 30,
        "lessons_included": 8,
    })
    assert plan.status_code == 201, plan.text
    charge = client.post("/billing/charges", headers=headers, json={
        "student_id": student_id,
        "plan_id": plan.json()["id"],
        "group_id": group_id,
        "starts_on": (today - timedelta(days=20)).isoformat(),
    })
    assert charge.status_code == 201, charge.text
    paid = client.patch(
        f"/payments/{charge.json()['payment']['id']}/paid",
        headers=headers,
        json={"method": "cash"},
    )
    assert paid.status_code == 200, paid.text

    for day_offset in range(1, 8):
        lesson_date = today - timedelta(days=20 - day_offset)
        lesson = client.post("/lesson-sessions", headers=headers, json={
            "group_id": group_id,
            "starts_at": datetime.combine(lesson_date, time(17), tzinfo=ZoneInfo("Europe/Kyiv")).isoformat(),
        })
        assert lesson.status_code == 201, lesson.text
        attendance = client.put(
            f"/lesson-sessions/{lesson.json()['id']}/attendance",
            headers=headers,
            json={"items": [{"student_id": student_id, "status": "present"}]},
        )
        assert attendance.status_code == 200, attendance.text

    next_lesson_date = today + timedelta(days=2)
    next_lesson = client.post("/lesson-sessions", headers=headers, json={
        "group_id": group_id,
        "starts_at": datetime.combine(next_lesson_date, time(17), tzinfo=ZoneInfo("Europe/Kyiv")).isoformat(),
    })
    assert next_lesson.status_code == 201, next_lesson.text

    page = client.get("/workspace/students/page", headers=headers)
    assert page.status_code == 200, page.text
    row = next(item for item in page.json()["items"] if item["student_id"] == student_id)
    assert row["billing"]["total_remaining_lessons"] == 1
    assert row["billing"]["next_due_date"] == next_lesson_date.isoformat()
