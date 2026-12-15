from uuid import UUID

from sqlalchemy.orm import Session

from app.db.session import engine
from app.models.core import PaymentTransaction


def test_duplicate_receipt_refund_does_not_reduce_original_charge(client):
    organization = client.post("/organizations", json={
        "name": "Refund Ledger School",
        "slug": "refund-ledger-school",
    })
    assert organization.status_code == 201, organization.text
    headers = {"X-Organization-Id": organization.json()["id"]}

    student = client.post("/students", headers=headers, json={
        "first_name": "Дитина",
    })
    assert student.status_code == 201, student.text
    payment = client.post("/payments", headers=headers, json={
        "student_id": student.json()["id"],
        "amount_minor": 200000,
    })
    assert payment.status_code == 201, payment.text

    paid = client.patch(
        f"/payments/{payment.json()['id']}/paid",
        headers=headers,
        json={"method": "cash"},
    )
    assert paid.status_code == 200, paid.text

    # Simulate a duplicate receipt imported into the ledger. Refunding that
    # duplicate must not also reduce the original subscription charge.
    with Session(engine) as db:
        db.add(PaymentTransaction(
            organization_id=UUID(organization.json()["id"]),
            payment_id=UUID(payment.json()["id"]),
            student_id=UUID(student.json()["id"]),
            kind="payment",
            amount_minor=200000,
            method="cash",
            note="Duplicate receipt entered by mistake",
        ))
        db.commit()

    refund = client.post(
        f"/payments/{payment.json()['id']}/refunds",
        headers=headers,
        json={
            "amount_minor": 200000,
            "note": "Повернення дубльованого платежу",
        },
    )
    assert refund.status_code == 201, refund.text
    body = refund.json()
    assert body["adjusted_amount_minor"] == 200000
    assert body["paid_minor"] == 400000
    assert body["refunded_minor"] == 200000
    assert body["balance_minor"] == 0
    assert body["credit_minor"] == 0
    assert body["status"] == "paid"
