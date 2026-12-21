import io
import re

from alembic import command
from alembic.config import Config

from app.core.config import settings


def test_production_upgrade_preserves_existing_records(monkeypatch):
    monkeypatch.setattr(settings, "migration_database_url", "postgresql://localhost/unused")
    sql = io.StringIO()
    command.upgrade(
        Config("alembic.ini", output_buffer=sql),
        "0033_trial_group_session:head",
        sql=True,
    )

    # Alembic must advance its own revision without inserting, deleting, or
    # updating any existing CRM records.
    mutations = re.findall(r"^\s*(?:INSERT INTO|DELETE FROM|UPDATE)\s+(\w+)", sql.getvalue(), re.I | re.M)
    assert mutations == ["alembic_version"] * 5
    assert "0038_personal_schedule" in sql.getvalue()
