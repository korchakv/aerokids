from uuid import UUID

from sqlalchemy import select

from app.db.session import SessionLocal
from app.models.core import StaffRole, User
from app.services import workspace_service


def _bootstrap(client, slug: str = "stage3-pages"):
    response = client.post(
        "/auth/bootstrap",
        json={
            "organization_name": "Stage 3 School",
            "organization_slug": slug,
            "full_name": "Owner",
            "email": f"owner-{slug}@example.com",
            "password": "very-secure-password",
        },
    )
    assert response.status_code == 201, response.text
    payload = response.json()
    return payload, {
        "Authorization": f"Bearer {payload['access_token']}",
        "X-Organization-Id": payload["organization_id"],
    }


def _create_student(client, headers, name: str, status: str = "active"):
    response = client.post("/students", headers=headers, json={"first_name": name, "age_at_inquiry": 10})
    assert response.status_code == 201, response.text
    student = response.json()
    lifecycle = client.patch(
        f"/students/{student['id']}/status",
        headers=headers,
        json={"student_status": status},
    )
    assert lifecycle.status_code == 200, lifecycle.text
    return student


def test_student_page_contract_filters_sorts_and_counts_in_database(client):
    _, headers = _bootstrap(client, "student-pages")
    for name in ("Anna", "Bohdan", "Daria", "Maksym", "Sofia"):
        _create_student(client, headers, name)
    _create_student(client, headers, "Paused", "paused")

    first = client.get("/workspace/students/page?limit=2&offset=0&sort=name", headers=headers)
    assert first.status_code == 200, first.text
    assert first.json()["total"] == 6
    assert first.json()["limit"] == 2
    assert first.json()["offset"] == 0
    assert [item["first_name"] for item in first.json()["items"]] == ["Anna", "Bohdan"]

    middle = client.get("/workspace/students/page?limit=2&offset=2&sort=name", headers=headers)
    assert middle.status_code == 200, middle.text
    assert [item["first_name"] for item in middle.json()["items"]] == ["Daria", "Maksym"]

    search = client.get("/workspace/students/page?q=Sof&limit=10", headers=headers)
    assert search.status_code == 200, search.text
    assert search.json()["total"] == 1
    assert search.json()["items"][0]["first_name"] == "Sofia"

    paused = client.get("/workspace/students/page?status=paused&limit=10", headers=headers)
    assert paused.status_code == 200, paused.text
    assert paused.json()["total"] == 1
    assert paused.json()["items"][0]["first_name"] == "Paused"


def test_group_page_contract_searches_and_sorts_by_active_size(client):
    _, headers = _bootstrap(client, "group-pages")
    group_ids = {}
    for name in ("Alpha", "Beta", "Gamma"):
        response = client.post("/groups", headers=headers, json={"name": name, "capacity": 8})
        assert response.status_code == 201, response.text
        group_ids[name] = response.json()["id"]

    for student_name, group_name in zip(("Іван", "Олена", "Марко"), ("Beta", "Beta", "Gamma")):
        student = _create_student(client, headers, student_name)
        enrolled = client.post(
            "/enrollments",
            headers=headers,
            json={"student_id": student["id"], "group_id": group_ids[group_name]},
        )
        assert enrolled.status_code == 201, enrolled.text

    page = client.get("/workspace/groups/page?sort=size_desc&limit=2", headers=headers)
    assert page.status_code == 200, page.text
    assert page.json()["total"] == 3
    assert [(item["name"], item["enrolled_count"]) for item in page.json()["items"]] == [
        ("Beta", 2),
        ("Gamma", 1),
    ]

    search = client.get("/workspace/groups/page?q=Alpha&limit=10", headers=headers)
    assert search.status_code == 200, search.text
    assert search.json()["total"] == 1
    assert search.json()["items"][0]["name"] == "Alpha"


def test_workspace_service_teacher_scope_returns_only_assigned_groups(client):
    bootstrap, headers = _bootstrap(client, "teacher-service-scope")
    group_a = client.post("/groups", headers=headers, json={"name": "Assigned", "capacity": 8}).json()
    group_b = client.post("/groups", headers=headers, json={"name": "Foreign", "capacity": 8}).json()

    invite = client.post(
        "/organization-invitations",
        headers=headers,
        json={"email": "stage3-teacher@example.com", "role": "teacher"},
    )
    assert invite.status_code == 201, invite.text
    accepted = client.post(
        "/auth/accept-invite",
        json={
            "invite_token": invite.json()["invite_token"],
            "full_name": "Викладач Тестовий",
            "password": "teacher-secure-password",
        },
    )
    assert accepted.status_code == 200, accepted.text

    staff = client.get("/staff", headers=headers)
    assert staff.status_code == 200, staff.text
    teacher = next(item for item in staff.json() if item["email"] == "stage3-teacher@example.com")
    assigned = client.post(
        f"/staff/{teacher['id']}/groups",
        headers=headers,
        json={"group_id": group_a["id"], "is_primary": True},
    )
    assert assigned.status_code == 201, assigned.text

    with SessionLocal() as db:
        user = db.scalar(select(User).where(User.email == "stage3-teacher@example.com"))
        assert user is not None
        allowed = workspace_service.assigned_group_ids_for_user(
            db,
            UUID(bootstrap["organization_id"]),
            user.id,
            StaffRole.TEACHER,
        )

    assert allowed == {UUID(group_a["id"])}
    assert UUID(group_b["id"]) not in allowed


def test_student_page_preserves_accountant_finance_visibility(client):
    bootstrap, owner_headers = _bootstrap(client, "accountant-student-pages")
    _create_student(client, owner_headers, "Finance Child")

    invite = client.post(
        "/organization-invitations",
        headers=owner_headers,
        json={"email": "stage3-accountant@example.com", "role": "accountant"},
    )
    assert invite.status_code == 201, invite.text
    accepted = client.post(
        "/auth/accept-invite",
        json={
            "invite_token": invite.json()["invite_token"],
            "full_name": "Бухгалтер Тестовий",
            "password": "accountant-secure-password",
        },
    )
    assert accepted.status_code == 200, accepted.text
    accountant_headers = {
        "Authorization": f"Bearer {accepted.json()['access_token']}",
        "X-Organization-Id": bootstrap["organization_id"],
    }

    page = client.get("/workspace/students/page?limit=10", headers=accountant_headers)
    assert page.status_code == 200, page.text
    assert page.json()["total"] == 1
    assert page.json()["items"][0]["first_name"] == "Finance Child"


def test_teacher_student_page_never_projects_a_foreign_active_group(client):
    bootstrap, owner_headers = _bootstrap(client, "teacher-page-group-projection")
    assigned_group = client.post(
        "/groups", headers=owner_headers, json={"name": "Assigned Group", "capacity": 8}
    ).json()
    foreign_group = client.post(
        "/groups", headers=owner_headers, json={"name": "Foreign Group", "capacity": 8}
    ).json()
    student = _create_student(client, owner_headers, "Shared Child")

    first_enrollment = client.post(
        "/enrollments",
        headers=owner_headers,
        json={"student_id": student["id"], "group_id": assigned_group["id"], "started_at": "2026-10-01"},
    )
    assert first_enrollment.status_code == 201, first_enrollment.text
    second_enrollment = client.post(
        "/enrollments",
        headers=owner_headers,
        json={"student_id": student["id"], "group_id": foreign_group["id"], "started_at": "2026-10-02"},
    )
    assert second_enrollment.status_code == 201, second_enrollment.text

    invite = client.post(
        "/organization-invitations",
        headers=owner_headers,
        json={"email": "projection-teacher@example.com", "role": "teacher"},
    )
    assert invite.status_code == 201, invite.text
    accepted = client.post(
        "/auth/accept-invite",
        json={
            "invite_token": invite.json()["invite_token"],
            "full_name": "Projection Teacher",
            "password": "teacher-secure-password",
        },
    )
    assert accepted.status_code == 200, accepted.text
    staff = client.get("/staff", headers=owner_headers)
    teacher = next(item for item in staff.json() if item["email"] == "projection-teacher@example.com")
    assignment = client.post(
        f"/staff/{teacher['id']}/groups",
        headers=owner_headers,
        json={"group_id": assigned_group["id"], "is_primary": True},
    )
    assert assignment.status_code == 201, assignment.text

    teacher_headers = {
        "Authorization": f"Bearer {accepted.json()['access_token']}",
        "X-Organization-Id": bootstrap["organization_id"],
    }
    page = client.get("/workspace/students/page?limit=10", headers=teacher_headers)
    assert page.status_code == 200, page.text
    assert page.json()["total"] == 1
    assert page.json()["items"][0]["group_id"] == assigned_group["id"]
    assert page.json()["items"][0]["group_name"] == "Assigned Group"


def test_contact_review_and_quick_edit_are_scoped_and_preserve_other_fields(client):
    owner, headers = _bootstrap(client, "contact-review")
    student = _create_student(client, headers, "Марта")
    missing = _create_student(client, headers, "Анна")
    clean = _create_student(client, headers, "Софія")
    org_id = UUID(owner["organization_id"])
    from app.models.core import Contact, StudentContact

    with SessionLocal() as db:
        first = Contact(organization_id=org_id, full_name="Олена", phone="incorrect")
        second = Contact(organization_id=org_id, full_name="Ірина", phone="+380671234567")
        db.add_all([first, second])
        db.flush()
        second_id = str(second.id)
        db.add_all([
            StudentContact(organization_id=org_id, student_id=UUID(student["id"]), contact_id=first.id, is_primary=True),
            StudentContact(organization_id=org_id, student_id=UUID(student["id"]), contact_id=second.id, is_primary=True),
            StudentContact(organization_id=org_id, student_id=UUID(clean["id"]), contact_id=second.id, is_primary=True),
        ])
        db.commit()

    page = client.get("/workspace/students/page?contact_issues=true&limit=1&offset=1", headers=headers).json()
    assert page["total"] == 2
    assert page["items"][0]["student_id"] == student["id"]
    assert set(page["items"][0]["contact_issues"]) == {"invalid_phone", "multiple_primary"}
    review = client.get("/workspace/students/page?contact_issues=true&limit=1", headers=headers).json()
    assert review["items"][0]["student_id"] == missing["id"]
    assert review["items"][0]["contact_issues"] == ["missing_contact"]

    url = f"/students/{student['id']}"
    other = client.post("/organizations", json={"name": "Other school", "slug": "contact-review-foreign"})
    assert other.status_code == 201, other.text
    other_headers = {"X-Organization-Id": other.json()["id"]}
    assert client.patch(url + "/quick-details", json={"field": "first_name", "value": "Марія"}, headers=other_headers).status_code == 404
    assert client.get(url + "/contact-choices", headers=other_headers).status_code == 404
    assert client.put(url + f"/primary-contact/{second_id}", headers=other_headers).status_code == 404
    assert client.put(url + f"/primary-contact/{second_id}", headers=headers).status_code == 204
    assert client.patch(url + "/quick-details", json={"field": "first_name", "value": "Марія"}, headers=headers).status_code == 204
    assert client.patch(url + "/quick-details", json={"field": "contact_phone", "value": "050 123 45 67"}, headers=headers).status_code == 204
    page = client.get("/workspace/students/page", headers=headers).json()
    by_id = {item["student_id"]: item for item in page["items"]}
    assert by_id[student["id"]]["first_name"] == "Марія"
    assert by_id[student["id"]]["age"] == 10
    assert by_id[student["id"]]["contact_name"] == "Ірина"
    assert by_id[student["id"]]["contact_issues"] == []
    assert by_id[clean["id"]]["contact_phone"] == "+380501234567"


def test_staff_intake_can_start_with_phone_and_save_without_age(client):
    _, headers = _bootstrap(client, "intake-phone-first")
    original = client.post("/intake", headers=headers, json={
        "phone": "0675554433", "contact_name": "Олена", "child_first_name": "Марко",
    })
    assert original.status_code == 201, original.text
    match = client.post("/intake/duplicate-check", headers=headers, json={"phone": "0675554433"})
    assert match.status_code == 200, match.text
    assert match.json()["matches"][0]["contact_name"] == "Олена"
    assert match.json()["matches"][0]["age"] is None
    assert not match.json()["matches"][0]["likely_same_student"]
    duplicate = client.post("/intake", headers=headers, json={
        "phone": "0675554433", "contact_name": "Олена", "child_first_name": "Марко", "child_age": 10,
    })
    assert duplicate.status_code == 409, duplicate.text
