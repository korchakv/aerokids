"""Store individual weekly lesson slots without rewriting attendance history."""

import sqlalchemy as sa
from alembic import op

revision = "0037_enrollment_weekly_schedule"
down_revision = "0036_lesson_control"
branch_labels = depends_on = None


def upgrade():
    op.create_table(
        "enrollment_weekly_schedules",
        sa.Column("enrollment_id", sa.Uuid(), sa.ForeignKey("enrollments.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("effective_on", sa.Date(), primary_key=True),
        sa.Column("weekday", sa.Integer()),
        sa.Column("start_time", sa.Time()),
        sa.CheckConstraint(
            "(weekday IS NULL AND start_time IS NULL) OR "
            "(weekday IS NOT NULL AND start_time IS NOT NULL AND weekday BETWEEN 0 AND 6)",
            name="ck_enrollment_weekly_slot",
        ),
    )


def downgrade():
    op.drop_table("enrollment_weekly_schedules")
