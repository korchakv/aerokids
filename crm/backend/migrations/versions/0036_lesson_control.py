"""Track unresolved visits and dated contact outcomes without rebilling history."""
import sqlalchemy as sa
from alembic import op

revision = "0036_lesson_control"
down_revision = "0035_auth_sessions"
branch_labels = depends_on = None


def upgrade():
    op.add_column("individual_attendance", sa.Column("pending_unit", sa.Boolean(), nullable=True))
    op.add_column("attendance_decisions", sa.Column("pending_unit", sa.Boolean(), nullable=True))
    op.create_table("billing_contacts",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("organization_id", sa.Uuid(), sa.ForeignKey("organizations.id"), nullable=False),
        sa.Column("student_id", sa.Uuid(), sa.ForeignKey("students.id"), nullable=False),
        sa.Column("actor_id", sa.Uuid(), sa.ForeignKey("users.id")),
        sa.Column("task", sa.String(180), nullable=False),
        sa.Column("outcome", sa.String(40), nullable=False),
        sa.Column("follow_on", sa.Date()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False))
    op.create_index("ix_contacts_org_student", "billing_contacts", ["organization_id", "student_id"])


def downgrade():
    op.drop_column("individual_attendance", "pending_unit")
    op.drop_table("billing_contacts")
    op.drop_column("attendance_decisions", "pending_unit")
