"""Carry unused subscription lessons forward and remove automatic makeup credits."""

from alembic import op
import sqlalchemy as sa


revision = "0034_lesson_balance_carryover"
down_revision = "0033_trial_group_session"
branch_labels = None
depends_on = None


def upgrade():
    # An excused absence simply leaves the lesson balance unchanged. It does
    # not create a separate makeup entitlement.
    op.execute(sa.text(
        "UPDATE subscription_plans "
        "SET excused_rule = 'dont_consume', makeup_expiry_days = NULL "
        "WHERE excused_rule <> 'dont_consume' OR makeup_expiry_days IS NOT NULL"
    ))
    # Preserve completed historical records for audit, but close pending
    # makeups because this workflow is no longer used.
    op.execute(sa.text(
        "UPDATE makeup_credits SET status = 'cancelled' WHERE status = 'pending'"
    ))


def downgrade():
    # Historical plan rules and pending makeup records are intentionally not
    # recreated; restoring them would re-enable a business rule that is no
    # longer supported.
    pass
