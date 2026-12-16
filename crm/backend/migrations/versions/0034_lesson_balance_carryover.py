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
    # EXCUSED is never billable, including historical rows created under an
    # older tariff configuration.
    op.execute(sa.text("""
        DELETE FROM subscription_usage
        WHERE EXISTS (
            SELECT 1 FROM attendance a
            WHERE a.session_id = subscription_usage.session_id
              AND a.student_id = subscription_usage.student_id
              AND a.status = 'EXCUSED'
        )
    """))
    op.execute(sa.text("""
        DELETE FROM individual_subscription_usage
        WHERE EXISTS (
            SELECT 1 FROM individual_attendance ia
            WHERE ia.session_id = individual_subscription_usage.session_id
              AND ia.status = 'excused'
        )
    """))

    # Backfill attended lessons that the former date cutoff left uncharged.
    # Allocate the missing visits to the oldest expired pack first, without
    # exceeding its remaining lesson count. Runtime attendance follows the
    # same oldest-first carry-forward rule after this migration.
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        op.execute(sa.text("""
        WITH usage_counts AS (
            SELECT subscription_id, COALESCE(SUM(units), 0)::int AS used
            FROM subscription_usage
            GROUP BY subscription_id
        ),
        ranked_subscriptions AS (
            SELECT
                a.id AS attendance_id,
                a.organization_id,
                a.student_id,
                a.session_id,
                a.status,
                ls.starts_at,
                (ls.starts_at AT TIME ZONE o.timezone)::date AS lesson_date,
                ss.id AS subscription_id,
                COALESCE(
                    ss.lessons_included,
                    CASE WHEN ss.period_days IS NULL THEN sp.lessons_included ELSE NULL END
                ) AS included,
                COALESCE(uc.used, 0) AS used,
                ROW_NUMBER() OVER (
                    PARTITION BY a.id
                    ORDER BY ss.starts_on, ss.created_at, ss.id
                ) AS subscription_rank
            FROM attendance a
            JOIN lesson_sessions ls ON ls.id = a.session_id
            JOIN organizations o ON o.id = a.organization_id
            JOIN student_subscriptions ss
              ON ss.organization_id = a.organization_id
             AND ss.student_id = a.student_id
            JOIN subscription_plans sp
              ON sp.organization_id = ss.organization_id
             AND sp.id = ss.plan_id
            LEFT JOIN usage_counts uc ON uc.subscription_id = ss.id
            WHERE a.status IN ('PRESENT', 'LATE')
              AND (a.status = 'PRESENT' OR sp.late_rule = 'consume')
              AND ls.status <> 'CANCELLED'
              AND NOT EXISTS (
                  SELECT 1 FROM subscription_usage existing
                  WHERE existing.session_id = a.session_id
                    AND existing.student_id = a.student_id
              )
              AND ss.status IN ('ACTIVE', 'EXPIRED')
              AND ss.starts_on <= (ls.starts_at AT TIME ZONE o.timezone)::date
              AND (ss.group_id IS NULL OR ss.group_id = ls.group_id)
              AND ss.ends_on IS NOT NULL
              AND ss.ends_on < (ls.starts_at AT TIME ZONE o.timezone)::date
              AND (
                  COALESCE(
                      ss.lessons_included,
                      CASE WHEN ss.period_days IS NULL THEN sp.lessons_included ELSE NULL END
                  ) IS NULL
                  OR COALESCE(uc.used, 0) < COALESCE(
                      ss.lessons_included,
                      CASE WHEN ss.period_days IS NULL THEN sp.lessons_included ELSE NULL END
                  )
              )
        ),
        oldest_only AS (
            SELECT * FROM ranked_subscriptions WHERE subscription_rank = 1
        ),
        ranked_sessions AS (
            SELECT *,
                ROW_NUMBER() OVER (
                    PARTITION BY subscription_id
                    ORDER BY starts_at, attendance_id
                ) AS session_rank
            FROM oldest_only
        )
        INSERT INTO subscription_usage
            (id, organization_id, subscription_id, student_id, session_id,
             attendance_id, units, source_status, created_at)
        SELECT
            gen_random_uuid(), organization_id, subscription_id, student_id,
            session_id, attendance_id, 1, lower(status::text), NOW()
        FROM ranked_sessions
        WHERE included IS NULL OR session_rank <= GREATEST(0, included - used)
        ON CONFLICT (session_id, student_id) DO NOTHING
        """))


def downgrade():
    # Historical plan rules and pending makeup records are intentionally not
    # recreated; restoring them would re-enable a business rule that is no
    # longer supported.
    pass
