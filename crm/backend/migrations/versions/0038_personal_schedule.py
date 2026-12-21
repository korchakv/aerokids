"""Add dated weekly patterns and per-lesson exceptions without rewriting legacy data."""
import sqlalchemy as sa
from alembic import op

revision = "0038_personal_schedule"
down_revision = "0037_enrollment_weekly_schedule"
branch_labels = depends_on = None


def common():
    return [
        sa.Column("organization_id", sa.Uuid(), sa.ForeignKey("organizations.id"), nullable=False, index=True),
        sa.Column("student_id", sa.Uuid(), sa.ForeignKey("students.id"), primary_key=True),
        sa.Column("plan_id", sa.Uuid(), sa.ForeignKey("subscription_plans.id"), nullable=False),
    ]


def upgrade():
    op.create_table("personal_schedules", *common(),
        sa.Column("effective_on", sa.Date(), primary_key=True),
        sa.Column("mode", sa.String(16), nullable=False),
        sa.Column("frequency", sa.Integer(), nullable=False),
        sa.Column("slots", sa.JSON(), nullable=False))
    op.create_table("lesson_bookings", *common(),
        sa.Column("session_id", sa.Uuid(), sa.ForeignKey("lesson_sessions.id"), primary_key=True),
        sa.Column("included", sa.Boolean(), nullable=False),
        sa.Column("source_id", sa.Uuid(), sa.ForeignKey("lesson_sessions.id")))


def downgrade():
    op.drop_table("lesson_bookings")
    op.drop_table("personal_schedules")
