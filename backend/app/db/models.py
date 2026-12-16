"""SQLAlchemy ORM models for DefinAm."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from datetime import date as date_type

from pgvector.sqlalchemy import Vector
from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    """Shared declarative base for all ORM models."""


# ── Schools ────────────────────────────────────────────────────────────────


class School(Base):
    """An organisation (school) that purchases group seats."""

    __tablename__ = "schools"

    id: Mapped[str] = mapped_column(
        UUID(as_uuid=False), primary_key=True, default=lambda: str(uuid.uuid4())
    )
    email: Mapped[str] = mapped_column(String(320), unique=True, nullable=False)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    active_seats: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(tz=UTC)
    )

    users: Mapped[list[User]] = relationship("User", back_populates="school")
    access_codes: Mapped[list[AccessCode]] = relationship(
        "AccessCode", back_populates="school"
    )
    classes: Mapped[list[SchoolClass]] = relationship(
        "SchoolClass", back_populates="school", cascade="all, delete-orphan"
    )


# ── School Classes ─────────────────────────────────────────────────────────


class SchoolClass(Base):
    """A classroom/class (e.g., SS2A) within a school."""

    __tablename__ = "school_classes"
    __table_args__ = (
        UniqueConstraint("school_id", "name", name="uq_school_class_name"),
    )

    id: Mapped[str] = mapped_column(
        UUID(as_uuid=False), primary_key=True, default=lambda: str(uuid.uuid4())
    )
    school_id: Mapped[str] = mapped_column(
        UUID(as_uuid=False),
        ForeignKey("schools.id", ondelete="CASCADE"),
        nullable=False,
    )
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(tz=UTC)
    )

    school: Mapped[School] = relationship("School", back_populates="classes")
    users: Mapped[list[User]] = relationship("User", back_populates="school_class")


# ── Users ──────────────────────────────────────────────────────────────────


class User(Base):
    """Platform user — individual student, org student, or admin."""

    __tablename__ = "users"

    id: Mapped[str] = mapped_column(
        UUID(as_uuid=False), primary_key=True, default=lambda: str(uuid.uuid4())
    )
    username: Mapped[str] = mapped_column(String(255), unique=True, nullable=False)
    email: Mapped[str | None] = mapped_column(String(255), index=True, nullable=True)
    name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    password_hash: Mapped[str | None] = mapped_column(Text, nullable=True)

    role: Mapped[str] = mapped_column(
        String(50), nullable=False
    )  # student_individual | student_org | admin
    org_id: Mapped[str | None] = mapped_column(
        UUID(as_uuid=False),
        ForeignKey("schools.id", ondelete="SET NULL"),
        nullable=True,
    )
    class_id: Mapped[str | None] = mapped_column(
        UUID(as_uuid=False),
        ForeignKey("school_classes.id", ondelete="SET NULL"),
        nullable=True,
    )
    device_fingerprint: Mapped[str | None] = mapped_column(Text, nullable=True)
    current_session_id: Mapped[str | None] = mapped_column(String(255), nullable=True)
    force_password_change: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False
    )
    # Stored when an existing user is promoted to super_admin via invite,
    # so the original role can be restored if they are removed.
    previous_role: Mapped[str | None] = mapped_column(String(50), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(tz=UTC)
    )
    last_seen_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True, index=True
    )

    school: Mapped[School | None] = relationship("School", back_populates="users")
    school_class: Mapped[SchoolClass | None] = relationship(
        "SchoolClass", back_populates="users"
    )


# ── Access Codes ───────────────────────────────────────────────────────────


class AccessCode(Base):
    """Individual or org access code used during registration."""

    __tablename__ = "access_codes"

    id: Mapped[str] = mapped_column(
        UUID(as_uuid=False), primary_key=True, default=lambda: str(uuid.uuid4())
    )
    code: Mapped[str] = mapped_column(String(20), unique=True, nullable=False)
    email: Mapped[str | None] = mapped_column(String(255), nullable=True)
    type: Mapped[str] = mapped_column(String(20), nullable=False)  # individual | org
    status: Mapped[str] = mapped_column(
        String(20), nullable=False, default="pending"
    )  # pending | active | revoked
    school_id: Mapped[str | None] = mapped_column(
        UUID(as_uuid=False),
        ForeignKey("schools.id", ondelete="SET NULL"),
        nullable=True,
    )
    activated_by: Mapped[str | None] = mapped_column(
        UUID(as_uuid=False), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    device_fingerprint: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(tz=UTC)
    )
    activated_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    expires_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    reminder_sent: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)

    school: Mapped[School | None] = relationship(
        "School", back_populates="access_codes"
    )


# ── Processed Webhooks ─────────────────────────────────────────────────────


class ProcessedWebhook(Base):
    """Idempotency guard — records Paystack references that have been handled."""

    __tablename__ = "processed_webhooks"

    reference: Mapped[str] = mapped_column(String(255), primary_key=True)
    processed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(tz=UTC)
    )


# ── Password Reset Tokens ──────────────────────────────────────────────────


class PasswordResetToken(Base):
    """Single-use, 1-hour password reset token for individual students."""

    __tablename__ = "password_reset_tokens"

    id: Mapped[str] = mapped_column(
        UUID(as_uuid=False), primary_key=True, default=lambda: str(uuid.uuid4())
    )
    user_id: Mapped[str] = mapped_column(
        UUID(as_uuid=False),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False
    )
    used: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(tz=UTC)
    )


# ── Subjects ────────────────────────────────────────────────────────────────


class Subject(Base):
    """WAEC subject (e.g., Mathematics, English, Chemistry)."""

    __tablename__ = "subjects"

    id: Mapped[str] = mapped_column(
        UUID(as_uuid=False), primary_key=True, default=lambda: str(uuid.uuid4())
    )
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    class_level: Mapped[str] = mapped_column(
        String(20), nullable=False
    )  # SS1, SS2, SS3
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(tz=UTC)
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=True, onupdate=lambda: datetime.now(tz=UTC)
    )

    chapters: Mapped[list[Chapter]] = relationship("Chapter", back_populates="subject")


# ── Chapters ────────────────────────────────────────────────────────────────


class Chapter(Base):
    """Chapter within a subject (e.g., Equations & Inequalities)."""

    __tablename__ = "chapters"

    id: Mapped[str] = mapped_column(
        UUID(as_uuid=False), primary_key=True, default=lambda: str(uuid.uuid4())
    )
    subject_id: Mapped[str] = mapped_column(
        UUID(as_uuid=False),
        ForeignKey("subjects.id", ondelete="CASCADE"),
        nullable=False,
    )
    chapter_num: Mapped[int] = mapped_column(Integer, nullable=False)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(tz=UTC)
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=True, onupdate=lambda: datetime.now(tz=UTC)
    )

    subject: Mapped[Subject] = relationship("Subject", back_populates="chapters")
    topics: Mapped[list[Topic]] = relationship("Topic", back_populates="chapter")


# ── Topics ──────────────────────────────────────────────────────────────────


# ── Syllabus Source Material (RAG) ─────────────────────────────────────────


class SyllabusChunk(Base):
    """A chunk of official WAEC syllabus text for a subject, with its
    embedding, used to ground AI-generated topic content and recall
    questions in the actual examinable scope instead of the model's
    general knowledge."""

    __tablename__ = "syllabus_chunks"

    id: Mapped[str] = mapped_column(
        UUID(as_uuid=False), primary_key=True, default=lambda: str(uuid.uuid4())
    )
    subject_name: Mapped[str] = mapped_column(String(100), nullable=False, index=True)
    heading: Mapped[str] = mapped_column(String(300), nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    embedding: Mapped[list[float] | None] = mapped_column(Vector(1536), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(tz=UTC)
    )


class Topic(Base):
    """Individual topic with 5-step learning content."""

    __tablename__ = "topics"

    __table_args__ = (
        CheckConstraint(
            "status IN ('draft', 'approved', 'published')", name="chk_topic_status"
        ),
    )

    id: Mapped[str] = mapped_column(
        UUID(as_uuid=False), primary_key=True, default=lambda: str(uuid.uuid4())
    )
    chapter_id: Mapped[str] = mapped_column(
        UUID(as_uuid=False),
        ForeignKey("chapters.id", ondelete="CASCADE"),
        nullable=False,
    )
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    content_step1: Mapped[str | None] = mapped_column(
        Text, nullable=True
    )  # Simple Definition
    content_step2: Mapped[str | None] = mapped_column(
        Text, nullable=True
    )  # Real-World Example
    content_step3: Mapped[str | None] = mapped_column(
        Text, nullable=True
    )  # Visual Breakdown
    practice_questions: Mapped[dict | None] = mapped_column(
        JSON, nullable=True
    )  # Step 4 questions
    recall_questions: Mapped[dict | None] = mapped_column(
        JSON, nullable=True
    )  # Daily Recall questions
    embedding: Mapped[list[float] | None] = mapped_column(
        Vector(1536), nullable=True
    )  # pgvector
    status: Mapped[str] = mapped_column(
        String(20), nullable=False, default="draft", server_default="'draft'"
    )  # draft, approved, published
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(tz=UTC)
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=True, onupdate=lambda: datetime.now(tz=UTC)
    )

    chapter: Mapped[Chapter] = relationship("Chapter", back_populates="topics")
    reviews: Mapped[list[TopicReview]] = relationship(
        "TopicReview", back_populates="topic"
    )
    recall_queue: Mapped[list[DailyRecallQueue]] = relationship(
        "DailyRecallQueue", back_populates="topic"
    )
    chat_messages: Mapped[list[ChatMessage]] = relationship(
        "ChatMessage", back_populates="topic"
    )


# ── Topic Reviews (SM-2) ──────────────────────────────────────────────────


class TopicReview(Base):
    """SM-2 spaced repetition data per student per topic."""

    __tablename__ = "topic_reviews"

    id: Mapped[str] = mapped_column(
        UUID(as_uuid=False), primary_key=True, default=lambda: str(uuid.uuid4())
    )
    topic_id: Mapped[str] = mapped_column(
        UUID(as_uuid=False),
        ForeignKey("topics.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    user_id: Mapped[str] = mapped_column(
        UUID(as_uuid=False),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    accuracy_score: Mapped[float | None] = mapped_column(Float, nullable=True)  # 0-100
    ease_factor: Mapped[float] = mapped_column(
        Float, nullable=False, default=2.5
    )  # Easiness factor
    interval_days: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    repetitions: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    last_reviewed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(tz=UTC)
    )
    next_review_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(tz=UTC)
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=True, onupdate=lambda: datetime.now(tz=UTC)
    )

    topic: Mapped[Topic] = relationship("Topic", back_populates="reviews")
    user: Mapped[User] = relationship("User")


# ── Daily Recall Queue ─────────────────────────────────────────────────────


class DailyRecallQueue(Base):
    """Pre-computed recall sessions for each student."""

    __tablename__ = "daily_recall_queue"

    id: Mapped[str] = mapped_column(
        UUID(as_uuid=False), primary_key=True, default=lambda: str(uuid.uuid4())
    )
    user_id: Mapped[str] = mapped_column(
        UUID(as_uuid=False),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    topic_id: Mapped[str] = mapped_column(
        UUID(as_uuid=False),
        ForeignKey("topics.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    due_date: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    completed: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0
    )  # 0 = pending, 1 = done
    rating: Mapped[int | None] = mapped_column(Integer, nullable=True)  # 0-5
    rated_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(tz=UTC)
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=True, onupdate=lambda: datetime.now(tz=UTC)
    )

    topic: Mapped[Topic] = relationship("Topic", back_populates="recall_queue")
    user: Mapped[User] = relationship("User")


# ── Chat Messages ──────────────────────────────────────────────────────────


class ChatMessage(Base):
    """AI chat history per student per topic."""

    __tablename__ = "chat_messages"

    id: Mapped[str] = mapped_column(
        UUID(as_uuid=False), primary_key=True, default=lambda: str(uuid.uuid4())
    )
    user_id: Mapped[str] = mapped_column(
        UUID(as_uuid=False),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
    )
    topic_id: Mapped[str | None] = mapped_column(
        UUID(as_uuid=False),
        ForeignKey("topics.id", ondelete="SET NULL"),
        nullable=True,
    )
    role: Mapped[str] = mapped_column(String(20), nullable=False)  # user, assistant
    content: Mapped[str] = mapped_column(Text, nullable=False)

    # NEW: Token tracking columns
    input_tokens: Mapped[int | None] = mapped_column(Integer, nullable=True)
    output_tokens: Mapped[int | None] = mapped_column(Integer, nullable=True)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(tz=UTC)
    )

    topic: Mapped[Topic | None] = relationship("Topic", back_populates="chat_messages")
    user: Mapped[User] = relationship("User")


# ── Daily Activity (streak signal) ────────────────────────────────────────


class DailyActivity(Base):
    """One row per (user, calendar day) the student meaningfully engaged
    with a topic — opened it, progressed through a step, completed
    practice, or did a recall review. Powers the streak, independent of
    whether a full topic/recall completion happened that day.
    """

    __tablename__ = "daily_activity"

    __table_args__ = (
        UniqueConstraint(
            "user_id", "activity_date", name="uq_daily_activity_user_date"
        ),
    )

    id: Mapped[str] = mapped_column(
        UUID(as_uuid=False), primary_key=True, default=lambda: str(uuid.uuid4())
    )
    user_id: Mapped[str] = mapped_column(
        UUID(as_uuid=False),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    activity_date: Mapped[date_type] = mapped_column(Date, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(tz=UTC)
    )

    user: Mapped[User] = relationship("User")


# ── Chat Daily Usage (Rate Limiting) ──────────────────────────────────────


class ChatDailyUsage(Base):
    """Tracks daily message count per student (50/day cap)."""

    __tablename__ = "chat_daily_usage"

    id: Mapped[str] = mapped_column(
        UUID(as_uuid=False), primary_key=True, default=lambda: str(uuid.uuid4())
    )
    user_id: Mapped[str] = mapped_column(
        UUID(as_uuid=False),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
    )
    date: Mapped[date_type] = mapped_column(Date, nullable=False)
    count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(tz=UTC)
    )

    user: Mapped[User] = relationship("User")


# ── FCM Registration Tokens ───────────────────────────────────────────────


class UserNotificationToken(Base):
    """FCM registration tokens associated with users for push notifications."""

    __tablename__ = "user_notification_tokens"

    id: Mapped[str] = mapped_column(
        UUID(as_uuid=False), primary_key=True, default=lambda: str(uuid.uuid4())
    )
    user_id: Mapped[str] = mapped_column(
        UUID(as_uuid=False),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    fcm_token: Mapped[str] = mapped_column(Text, nullable=False, unique=True)
    device_type: Mapped[str | None] = mapped_column(
        String(50), nullable=True
    )  # web, android, ios
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(tz=UTC)
    )
    last_used_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(tz=UTC)
    )

    user: Mapped[User] = relationship("User")


# ── Audit Logs ─────────────────────────────────────────────────────────────


class AuditLog(Base):
    """Append-only audit log of administrative and security events."""

    __tablename__ = "audit_logs"

    id: Mapped[str] = mapped_column(
        UUID(as_uuid=False), primary_key=True, default=lambda: str(uuid.uuid4())
    )
    actor_user_id: Mapped[str | None] = mapped_column(
        UUID(as_uuid=False),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    actor_username: Mapped[str] = mapped_column(String(255), nullable=False)
    action: Mapped[str] = mapped_column(String(100), nullable=False, index=True)
    target_type: Mapped[str | None] = mapped_column(String(100), nullable=True)
    target_id: Mapped[str | None] = mapped_column(String(255), nullable=True)
    details: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    ip: Mapped[str | None] = mapped_column(String(45), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(tz=UTC),
        index=True,
    )

    actor: Mapped[User | None] = relationship("User")


# ── Super Admin Invites ────────────────────────────────────────────────────


class SuperAdminInvite(Base):
    """Single-use invite for a new super admin.

    The raw token is never stored.  Only a SHA-256 hex digest is kept so
    that a database breach does not yield valid invite links.
    """

    __tablename__ = "super_admin_invites"

    id: Mapped[str] = mapped_column(
        UUID(as_uuid=False), primary_key=True, default=lambda: str(uuid.uuid4())
    )
    # Normalised (lowercased) email of the invitee.
    email: Mapped[str] = mapped_column(String(320), nullable=False, index=True)
    # SHA-256 hex of the raw secrets.token_urlsafe(32) token.
    token_hash: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    # pending | accepted | revoked  (expired is computed from expires_at)
    status: Mapped[str] = mapped_column(
        String(20), nullable=False, default="pending", index=True
    )
    invited_by: Mapped[str | None] = mapped_column(
        UUID(as_uuid=False),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    # Role the invitee had before promotion (NULL if they were a new account).
    previous_role: Mapped[str | None] = mapped_column(String(50), nullable=True)
    # Whether to delete the account (True) or demote it (False) on removal.
    created_via_invite: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(tz=UTC)
    )
    expires_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False
    )
    accepted_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    # FK to the user row that was created or promoted when accepting.
    accepted_by: Mapped[str | None] = mapped_column(
        UUID(as_uuid=False),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )

    inviter: Mapped[User | None] = relationship(
        "User", foreign_keys=[invited_by], lazy="select"
    )
    acceptee: Mapped[User | None] = relationship(
        "User", foreign_keys=[accepted_by], lazy="select"
    )


# ── Notification Log (Idempotency & Audit) ─────────────────────────────────


class NotificationLog(Base):
    """Tracks push notification dispatches per user, kind, and local date."""

    __tablename__ = "notification_log"
    __table_args__ = (
        UniqueConstraint(
            "user_id",
            "kind",
            "local_date",
            name="uq_notification_log_user_kind_date",
        ),
    )

    id: Mapped[str] = mapped_column(
        UUID(as_uuid=False), primary_key=True, default=lambda: str(uuid.uuid4())
    )
    user_id: Mapped[str] = mapped_column(
        UUID(as_uuid=False),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    kind: Mapped[str] = mapped_column(String(50), nullable=False)
    local_date: Mapped[date_type] = mapped_column(Date, nullable=False)
    status: Mapped[str] = mapped_column(String(30), nullable=False, default="pending")
    error_code: Mapped[str | None] = mapped_column(String(100), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(tz=UTC)
    )

    user: Mapped[User] = relationship("User")
