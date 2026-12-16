"""add_notification_log_table

Revision ID: a3f9c8e1d2b4
Revises: 2dbed7713fe7
Create Date: 2026-12-08

Adds the notification_log table to enforce once-per-day idempotency per
(user_id, kind, local_date) and record push notification delivery outcomes.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "a3f9c8e1d2b4"
down_revision: str | None = "2dbed7713fe7"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "notification_log",
        sa.Column("id", sa.UUID(as_uuid=False), nullable=False),
        sa.Column("user_id", sa.UUID(as_uuid=False), nullable=False),
        sa.Column("kind", sa.String(length=50), nullable=False),
        sa.Column("local_date", sa.Date(), nullable=False),
        sa.Column(
            "status",
            sa.String(length=30),
            nullable=False,
            server_default="pending",
        ),
        sa.Column("error_code", sa.String(length=100), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "user_id",
            "kind",
            "local_date",
            name="uq_notification_log_user_kind_date",
        ),
    )
    op.create_index(
        op.f("ix_notification_log_user_id"),
        "notification_log",
        ["user_id"],
        unique=False,
    )
    op.create_index(
        "ix_notification_log_kind_local_date",
        "notification_log",
        ["kind", "local_date"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index("ix_notification_log_kind_local_date", table_name="notification_log")
    op.drop_index(op.f("ix_notification_log_user_id"), table_name="notification_log")
    op.drop_table("notification_log")
