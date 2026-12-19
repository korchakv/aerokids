"""Keep historical attendance, lesson usage, and makeup credits intact."""

revision = "0034_lesson_balance_carryover"
down_revision = "0033_trial_group_session"
branch_labels = None
depends_on = None


def upgrade():
    # Carry-forward rules apply at runtime. Deployment must preserve existing
    # tariff rules, recorded deductions, and makeup entitlements.
    pass


def downgrade():
    pass
