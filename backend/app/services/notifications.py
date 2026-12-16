"""Scheduled daily push notification service (spaced review, streak, inactivity)."""

from __future__ import annotations

import json
import logging
import uuid
from collections import Counter, defaultdict
from collections.abc import Callable
from datetime import UTC, date, datetime, timedelta
from typing import Any, Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from firebase_admin import messaging
from sqlalchemy import Date, and_, cast, exists, func, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert

from app.core.config import get_settings
from app.db.database import db_session
from app.db.models import (
    DailyActivity,
    DailyRecallQueue,
    NotificationLog,
    Topic,
    TopicReview,
    User,
    UserNotificationToken,
)
from app.services.activity import compute_streak
from app.services.fcm import send_multicast_fcm
from app.services.recall_utils import is_valid_recall_questions

logger = logging.getLogger(__name__)

STUDENT_ROLES = ("student_individual", "student_org")

KIND_RECALL_DUE = "recall_due"
KIND_STREAK_REMINDER = "streak_reminder"
KIND_INACTIVITY_REMINDER = "inactivity_reminder"

NotificationKind = Literal[
    "all", "recall_due", "streak_reminder", "inactivity_reminder"
]


def resolve_local_date(
    now_utc: datetime | None = None,
    timezone_name: str | None = None,
) -> tuple[datetime, ZoneInfo, date]:
    """Resolve current UTC timestamp, target ZoneInfo, and local calendar date."""
    settings = get_settings()
    tz_str = timezone_name or settings.notification_timezone or "Africa/Lagos"
    try:
        tz = ZoneInfo(tz_str)
    except ZoneInfoNotFoundError:
        logger.warning("Invalid NOTIFICATION_TIMEZONE '%s'; falling back to UTC.", tz_str)
        tz = ZoneInfo("UTC")

    utc_now = now_utc.astimezone(UTC) if now_utc is not None else datetime.now(UTC)
    return utc_now, tz, utc_now.astimezone(tz).date()


def build_recall_due_copy(due_count: int) -> tuple[str, str]:
    """Return short, neutral notification title and body for due reviews."""
    noun = "topic" if due_count == 1 else "topics"
    return (
        "Daily Review Reminder",
        f"You have {due_count} {noun} due for review.",
    )


def build_streak_reminder_copy(streak_days: int) -> tuple[str, str]:
    """Return short, neutral notification title and body for streak reminders."""
    return (
        "Keep your streak alive",
        f"You have a {streak_days}-day streak. Open Recall to keep it going.",
    )


def build_inactivity_reminder_copy(days_away: int) -> tuple[str, str]:
    """Return short, neutral notification title and body for inactivity nudges."""
    return (
        "Time for a quick study session",
        f"You haven't checked in for {days_away} days. Open Recall for a quick session.",
    )


async def _get_due_recall_counts(
    now_utc: datetime,
) -> dict[str, int]:
    """Return {user_id: due_topic_count} matching GET /recall/queue eligibility."""
    async with db_session() as session:
        result = await session.execute(
            select(TopicReview.user_id, Topic.recall_questions)
            .join(Topic, TopicReview.topic_id == Topic.id)
            .join(User, TopicReview.user_id == User.id)
            .where(
                User.role.in_(STUDENT_ROLES),
                Topic.status == "published",
                Topic.recall_questions.is_not(None),
                TopicReview.next_review_at.is_not(None),
                TopicReview.next_review_at <= now_utc,
            )
        )
        rows = result.all()

    counts: dict[str, int] = defaultdict(int)
    for user_id, recall_qs in rows:
        if is_valid_recall_questions(recall_qs):
            counts[user_id] += 1
    return dict(counts)


async def _get_streak_reminder_candidates(
    local_date: date,
    excluded_user_ids: set[str],
) -> dict[str, int]:
    """Return {user_id: streak_days} for students active yesterday but not today."""
    yesterday = local_date - timedelta(days=1)

    async with db_session() as session:
        has_token = exists(
            select(UserNotificationToken.id).where(
                UserNotificationToken.user_id == User.id
            )
        )
        active_yesterday_activity = exists(
            select(DailyActivity.id).where(
                DailyActivity.user_id == User.id,
                DailyActivity.activity_date == yesterday,
            )
        )
        active_yesterday_recall = exists(
            select(DailyRecallQueue.id).where(
                DailyRecallQueue.user_id == User.id,
                DailyRecallQueue.completed == 1,
                cast(DailyRecallQueue.due_date, Date) == yesterday,
            )
        )
        active_today_activity = exists(
            select(DailyActivity.id).where(
                DailyActivity.user_id == User.id,
                DailyActivity.activity_date == local_date,
            )
        )
        active_today_recall = exists(
            select(DailyRecallQueue.id).where(
                DailyRecallQueue.user_id == User.id,
                DailyRecallQueue.completed == 1,
                cast(DailyRecallQueue.due_date, Date) == local_date,
            )
        )

        stmt = select(User.id).where(
            User.role.in_(STUDENT_ROLES),
            has_token,
            (active_yesterday_activity | active_yesterday_recall),
            ~(active_today_activity | active_today_recall),
        )
        if excluded_user_ids:
            stmt = stmt.where(User.id.not_in(excluded_user_ids))

        candidate_ids = list((await session.execute(stmt)).scalars().all())
        if not candidate_ids:
            return {}

        activity_rows = (
            await session.execute(
                select(DailyActivity.user_id, DailyActivity.activity_date).where(
                    DailyActivity.user_id.in_(candidate_ids)
                )
            )
        ).all()

        recall_rows = (
            await session.execute(
                select(
                    DailyRecallQueue.user_id,
                    cast(DailyRecallQueue.due_date, Date).label("day"),
                ).where(
                    and_(
                        DailyRecallQueue.user_id.in_(candidate_ids),
                        DailyRecallQueue.completed == 1,
                    )
                )
            )
        ).all()

    user_days: dict[str, set[date]] = defaultdict(set)
    for uid, day in activity_rows:
        if day is not None:
            user_days[uid].add(day)
    for uid, day in recall_rows:
        if day is not None:
            user_days[uid].add(day)

    streaks: dict[str, int] = {}
    for uid in candidate_ids:
        streak = compute_streak(sorted(user_days[uid], reverse=True), local_date)
        if streak >= 1:
            streaks[uid] = streak
    return streaks


async def _get_inactivity_reminder_candidates(
    now_utc: datetime,
    tz: ZoneInfo,
    local_date: date,
    inactivity_days: int,
    cooldown_days: int,
    excluded_user_ids: set[str],
) -> dict[str, int]:
    """Return {user_id: days_away} for inactive students outside cooldown."""
    cutoff_utc = now_utc - timedelta(days=max(1, inactivity_days))
    cooldown_start = local_date - timedelta(days=max(1, cooldown_days) - 1)
    last_activity_expr = func.coalesce(User.last_seen_at, User.created_at)

    async with db_session() as session:
        has_token = exists(
            select(UserNotificationToken.id).where(
                UserNotificationToken.user_id == User.id
            )
        )
        recent_inactivity_log = exists(
            select(NotificationLog.id).where(
                NotificationLog.user_id == User.id,
                NotificationLog.kind == KIND_INACTIVITY_REMINDER,
                NotificationLog.status == "sent",
                NotificationLog.local_date >= cooldown_start,
            )
        )

        stmt = select(User.id, last_activity_expr.label("last_active")).where(
            User.role.in_(STUDENT_ROLES),
            has_token,
            last_activity_expr <= cutoff_utc,
            ~recent_inactivity_log,
        )
        if excluded_user_ids:
            stmt = stmt.where(User.id.not_in(excluded_user_ids))

        rows = (await session.execute(stmt)).all()

    inactive_users: dict[str, int] = {}
    for uid, last_active in rows:
        if last_active is None:
            continue
        last_active_utc = (
            last_active.replace(tzinfo=UTC)
            if last_active.tzinfo is None
            else last_active.astimezone(UTC)
        )
        last_local = last_active_utc.astimezone(tz).date()
        days_away = max(inactivity_days, (local_date - last_local).days)
        inactive_users[uid] = days_away
    return inactive_users


async def _get_already_logged_today(local_date: date) -> set[str]:
    """Return user IDs that already have any notification_log entry for local_date."""
    async with db_session() as session:
        result = await session.execute(
            select(NotificationLog.user_id).where(
                NotificationLog.local_date == local_date
            )
        )
        return set(result.scalars().all())


async def _claim_notification_slot(
    user_id: str,
    kind: str,
    local_date: date,
    now_utc: datetime,
) -> str | None:
    """Insert a pending NotificationLog row; return row ID if claimed, else None."""
    log_id = str(uuid.uuid4())
    async with db_session() as session:
        stmt = (
            pg_insert(NotificationLog)
            .values(
                id=log_id,
                user_id=user_id,
                kind=kind,
                local_date=local_date,
                status="pending",
                error_code=None,
                created_at=now_utc,
            )
            .on_conflict_do_nothing(constraint="uq_notification_log_user_kind_date")
            .returning(NotificationLog.id)
        )
        claimed_id = (await session.execute(stmt)).scalar_one_or_none()
        await session.commit()
    return claimed_id


async def _finalize_notification_slot(
    log_id: str,
    status: str,
    error_code: str | None = None,
) -> None:
    """Record the outcome of a claimed notification dispatch."""
    async with db_session() as session:
        await session.execute(
            update(NotificationLog)
            .where(NotificationLog.id == log_id)
            .values(status=status, error_code=error_code)
        )
        await session.commit()


async def _dispatch_notification(
    *,
    user_id: str,
    kind: str,
    local_date: date,
    now_utc: datetime,
    title: str,
    body: str,
    link: str,
    fcm_sender: Callable[[messaging.MulticastMessage], Any] | None,
) -> dict[str, Any]:
    """Claim idempotency slot, send via FCM, and record outcome."""
    log_id = await _claim_notification_slot(user_id, kind, local_date, now_utc)
    if log_id is None:
        return {"outcome": "skipped", "reason": "already_logged", "purged_count": 0}

    tag = f"{kind}:{local_date.isoformat()}"
    fcm_res = await send_multicast_fcm(
        user_ids=[user_id],
        title=title,
        body=body,
        data={
            "type": kind,
            "link": link,
            "tag": tag,
            "local_date": local_date.isoformat(),
        },
        fcm_sender=fcm_sender,
    )

    purged = int(fcm_res.get("purged_count", 0))
    error_codes: dict[str, int] = fcm_res.get("error_codes") or {}

    if fcm_res.get("dry_run"):
        await _finalize_notification_slot(log_id, "skipped", "fcm_not_configured")
        return {"outcome": "skipped", "reason": "dry_run", "purged_count": purged}

    if fcm_res.get("reason") == "no registered devices":
        await _finalize_notification_slot(log_id, "skipped", "no_tokens")
        return {"outcome": "skipped", "reason": "no_tokens", "purged_count": purged}

    if fcm_res.get("success_count", 0) > 0:
        await _finalize_notification_slot(log_id, "sent", None)
        return {"outcome": "sent", "purged_count": purged}

    first_err = next(iter(error_codes), "send_failed")
    await _finalize_notification_slot(log_id, "failed", first_err)
    return {
        "outcome": "failed",
        "error_codes": error_codes or {first_err: 1},
        "purged_count": purged,
    }


async def run_daily_notifications(
    *,
    kind: NotificationKind = "all",
    now: datetime | None = None,
    timezone_name: str | None = None,
    fcm_sender: Callable[[messaging.MulticastMessage], Any] | None = None,
) -> dict[str, Any]:
    """Evaluate eligible students and send idempotent daily push notifications."""
    settings = get_settings()
    now_utc, tz, local_date = resolve_local_date(now, timezone_name)

    due_counts_by_kind: dict[str, int] = {
        KIND_RECALL_DUE: 0,
        KIND_STREAK_REMINDER: 0,
        KIND_INACTIVITY_REMINDER: 0,
    }
    sent_count = 0
    skipped_count = 0
    skipped_reasons: Counter[str] = Counter()
    failed_count = 0
    failed_by_error_code: Counter[str] = Counter()
    purged_tokens = 0
    evaluated_count = 0

    def _record_result(res: dict[str, Any]) -> None:
        nonlocal sent_count, skipped_count, failed_count, purged_tokens
        purged_tokens += int(res.get("purged_count", 0))
        outcome = res["outcome"]
        if outcome == "sent":
            sent_count += 1
        elif outcome == "skipped":
            skipped_count += 1
            skipped_reasons[res.get("reason", "unknown")] += 1
        else:
            failed_count += 1
            for code, cnt in (res.get("error_codes") or {"send_failed": 1}).items():
                failed_by_error_code[code] += cnt

    notified_today = await _get_already_logged_today(local_date)
    targeted_this_run: set[str] = set()

    # 1. Spaced-review reminders
    if kind in ("all", KIND_RECALL_DUE):
        due_users = await _get_due_recall_counts(now_utc)
        due_counts_by_kind[KIND_RECALL_DUE] = len(due_users)
        for user_id, due_count in due_users.items():
            evaluated_count += 1
            targeted_this_run.add(user_id)
            title, body = build_recall_due_copy(due_count)
            res = await _dispatch_notification(
                user_id=user_id,
                kind=KIND_RECALL_DUE,
                local_date=local_date,
                now_utc=now_utc,
                title=title,
                body=body,
                link="/student/review",
                fcm_sender=fcm_sender,
            )
            _record_result(res)

    # 2. Streak reminders (skip users already targeted by recall_due on the same run)
    if kind in ("all", KIND_STREAK_REMINDER):
        excluded = (
            (notified_today | targeted_this_run)
            if kind == "all"
            else set()
        )
        streak_users = await _get_streak_reminder_candidates(local_date, excluded)
        due_counts_by_kind[KIND_STREAK_REMINDER] = len(streak_users)
        for user_id, streak_days in streak_users.items():
            evaluated_count += 1
            targeted_this_run.add(user_id)
            title, body = build_streak_reminder_copy(streak_days)
            res = await _dispatch_notification(
                user_id=user_id,
                kind=KIND_STREAK_REMINDER,
                local_date=local_date,
                now_utc=now_utc,
                title=title,
                body=body,
                link="/student",
                fcm_sender=fcm_sender,
            )
            _record_result(res)

    # 3. Inactivity reminders (skip users already notified today or within cooldown)
    if kind in ("all", KIND_INACTIVITY_REMINDER):
        excluded = (
            (notified_today | targeted_this_run)
            if kind == "all"
            else set()
        )
        inactive_users = await _get_inactivity_reminder_candidates(
            now_utc=now_utc,
            tz=tz,
            local_date=local_date,
            inactivity_days=settings.inactivity_reminder_days,
            cooldown_days=settings.inactivity_cooldown_days,
            excluded_user_ids=excluded,
        )
        due_counts_by_kind[KIND_INACTIVITY_REMINDER] = len(inactive_users)
        for user_id, days_away in inactive_users.items():
            evaluated_count += 1
            title, body = build_inactivity_reminder_copy(days_away)
            res = await _dispatch_notification(
                user_id=user_id,
                kind=KIND_INACTIVITY_REMINDER,
                local_date=local_date,
                now_utc=now_utc,
                title=title,
                body=body,
                link="/student",
                fcm_sender=fcm_sender,
            )
            _record_result(res)

    summary: dict[str, Any] = {
        "local_date": local_date.isoformat(),
        "timezone": str(tz),
        "kind": kind,
        "evaluated": evaluated_count,
        "due": sum(due_counts_by_kind.values()),
        "due_by_kind": due_counts_by_kind,
        "sent": sent_count,
        "skipped": skipped_count,
        "skipped_by_reason": dict(skipped_reasons),
        "failed": failed_count,
        "failed_by_error_code": dict(failed_by_error_code),
        "purged_tokens": purged_tokens,
    }
    logger.info("notification_run_complete %s", json.dumps(summary, sort_keys=True))
    return summary
