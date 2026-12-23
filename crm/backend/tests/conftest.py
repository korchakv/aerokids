import os

os.environ["DATABASE_URL"] = os.getenv("TEST_DATABASE_URL", "sqlite:///./test_schoolcrm.db")
os.environ.setdefault("JWT_SECRET", "test-only-jwt-secret-at-least-32-characters-long")

import pytest
from fastapi.testclient import TestClient

from app.db.base import Base
from app.db.session import engine
from app.main import app


@pytest.fixture(autouse=True)
def clean_db():
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    yield
    Base.metadata.drop_all(bind=engine)


@pytest.fixture
def client():
    return TestClient(app)


@pytest.fixture
def legacy_invoices(monkeypatch):
    """Exercise the opt-in invoice policy separately from the visit-based default."""
    from app.core.config import settings
    monkeypatch.setattr(settings, "legacy_invoice_billing", True)
