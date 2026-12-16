from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from firebase_admin import messaging
from httpx import ASGITransport, AsyncClient

from app.core.config import Settings
from app.main import app
from app.services import notifications as notif_svc
from app.services.recall_utils import is_valid_recall_questions

pytestmark = pytest.mark.anyio


def test_resolve_local_date_africa_lagos_boundary():
    # 23:30 UTC on Dec 7 is 00:30 WAT on Dec 8 in Africa/Lagos (UTC+1)
    utc_late = datetime(2026, 12, 7, 23, 30, tzinfo=UTC)
    _, _, lagos_date = notif_svc.resolve_local_date(utc_late, "Africa/Lagos")
    assert lagos_date == date(2026, 12, 8)

    # 22:59 UTC on Dec 7 is 23:59 WAT on Dec 7 in Africa/Lagos
    utc_before = datetime(2026, 12, 7, 22, 59, tzinfo=UTC)
    _, _, lagos_date_before = notif_svc.resolve_local_date(utc_before, "Africa/Lagos")
    assert lagos_date_before == date(2026, 12, 7)


def test_copy_helpers_and_recall_question_validation():
    assert notif_svc.build_recall_due_copy(1) == (
        "Daily Review Reminder",
        "You have 1 topic due for review.",
    )
    assert notif_svc.build_recall_due_copy(3) == (
        "Daily Review Reminder",
        "You have 3 topics due for review.",
    )
    assert is_valid_recall_questions({"question": "Q", "model_answer": "A"})
    assert not is_valid_recall_questions({"question": "Q"})
    assert not is_valid_recall_questions(None)


async def test_due_recall_selection_filters_invalid_questions():
    rows = [
        ("student-1", {"question": "Q1", "model_answer": "A1"}),
        ("student-1", {"question": "Q2", "model_answer": "A2"}),
        ("student-2", {"question": "Missing answer"}),
        ("student-3", None),
    ]
    mock_session = AsyncMock()
    mock_result = MagicMock()
    mock_result.all.return_value = rows
    mock_session.execute.return_value = mock_result

    class FakeCtx:
        async def __aenter__(self):
            return mock_session

        async def __aexit__(self, *args):
            return None

    with patch("app.services.notifications.db_session", return_value=FakeCtx()):
        counts = await notif_svc._get_due_recall_counts(datetime.now(UTC))

    assert counts == {"student-1": 2}


async def test_run_daily_notifications_idempotency_and_fake_fcm():
    """Second run on the same Africa/Lagos local_date sends nothing."""
    claimed_slots: dict[tuple[str, str, date], dict] = {}
    sent_messages: list[messaging.MulticastMessage] = []

    async def fake_claim(user_id: str, kind: str, local_date: date, now_utc: datetime):
        key = (user_id, kind, local_date)
        if key in claimed_slots:
            return None
        row_id = f"log-{len(claimed_slots) + 1}"
        claimed_slots[key] = {"id": row_id, "status": "pending", "error_code": None}
        return row_id

    async def fake_finalize(log_id: str, status: str, error_code: str | None = None):
        for entry in claimed_slots.values():
            if entry["id"] == log_id:
                entry["status"] = status
                entry["error_code"] = error_code

    async def fake_already_logged(local_date: date):
        return {uid for (uid, _k, d) in claimed_slots if d == local_date}

    async def fake_send_multicast(
        user_ids: list[str],
        title: str,
        body: str,
        data: dict[str, str] | None = None,
        *,
        fcm_sender=None,
    ):
        if fcm_sender is not None:
            fcm_sender(
                messaging.MulticastMessage(
                    data={"title": title, "body": body, **(data or {})},
                    tokens=[f"tok-{uid}" for uid in user_ids],
                )
            )
        return {
            "status": "completed",
            "dry_run": False,
            "success_count": len(user_ids),
            "failure_count": 0,
            "purged_count": 0,
            "error_codes": {},
        }

    def fake_fcm_client(msg: messaging.MulticastMessage):
        sent_messages.append(msg)
        return MagicMock(success_count=len(msg.tokens), failure_count=0, responses=[])

    # Run at 23:30 UTC on Dec 7 -> 00:30 WAT Dec 8
    run_time_1 = datetime(2026, 12, 7, 23, 30, tzinfo=UTC)
    # Second run at 07:00 UTC on Dec 8 -> still Dec 8 in Africa/Lagos!
    run_time_2 = datetime(2026, 12, 8, 7, 0, tzinfo=UTC)

    with (
        patch(
            "app.services.notifications._get_due_recall_counts",
            AsyncMock(return_value={"student-due": 2}),
        ),
        patch(
            "app.services.notifications._get_streak_reminder_candidates",
            AsyncMock(return_value={"student-streak": 4}),
        ),
        patch(
            "app.services.notifications._get_inactivity_reminder_candidates",
            AsyncMock(return_value={"student-inactive": 5}),
        ),
        patch(
            "app.services.notifications._get_already_logged_today",
            side_effect=fake_already_logged,
        ),
        patch(
            "app.services.notifications._claim_notification_slot",
            side_effect=fake_claim,
        ),
        patch(
            "app.services.notifications._finalize_notification_slot",
            side_effect=fake_finalize,
        ),
        patch(
            "app.services.notifications.send_multicast_fcm",
            side_effect=fake_send_multicast,
        ),
    ):
        res1 = await notif_svc.run_daily_notifications(
            now=run_time_1,
            timezone_name="Africa/Lagos",
            fcm_sender=fake_fcm_client,
        )
        res2 = await notif_svc.run_daily_notifications(
            now=run_time_2,
            timezone_name="Africa/Lagos",
            fcm_sender=fake_fcm_client,
        )

    assert res1["local_date"] == "2026-12-08"
    assert res1["sent"] == 3
    assert res1["skipped"] == 0
    assert len(sent_messages) == 3

    # Verify second run on same Africa/Lagos day sent nothing
    assert res2["local_date"] == "2026-12-08"
    assert res2["sent"] == 0
    assert res2["skipped"] == 3
    assert res2["skipped_by_reason"] == {"already_logged": 3}
    assert len(sent_messages) == 3
    assert all(v["status"] == "sent" for v in claimed_slots.values())


async def test_streak_candidates_exclude_recall_due_users_on_same_run():
    """Users receiving recall_due in the same run are excluded from streak_reminder."""
    captured_excluded: list[set[str]] = []

    async def fake_streak(local_date: date, excluded_user_ids: set[str]):
        captured_excluded.append(set(excluded_user_ids))
        return {}

    async def fake_inactive(**kwargs):
        captured_excluded.append(set(kwargs["excluded_user_ids"]))
        return {}

    with (
        patch(
            "app.services.notifications._get_due_recall_counts",
            AsyncMock(return_value={"student-1": 1}),
        ),
        patch(
            "app.services.notifications._get_streak_reminder_candidates",
            side_effect=fake_streak,
        ),
        patch(
            "app.services.notifications._get_inactivity_reminder_candidates",
            side_effect=fake_inactive,
        ),
        patch(
            "app.services.notifications._get_already_logged_today",
            AsyncMock(return_value=set()),
        ),
        patch(
            "app.services.notifications._dispatch_notification",
            AsyncMock(return_value={"outcome": "sent", "purged_count": 0}),
        ),
    ):
        await notif_svc.run_daily_notifications(
            now=datetime(2026, 12, 8, 7, 0, tzinfo=UTC)
        )

    assert "student-1" in captured_excluded[0]
    assert "student-1" in captured_excluded[1]


async def test_inactivity_days_away_calculation():
    now_utc = datetime(2026, 12, 8, 7, 0, tzinfo=UTC)
    _, tz, local_date = notif_svc.resolve_local_date(now_utc, "Africa/Lagos")

    mock_session = AsyncMock()
    mock_result = MagicMock()
    mock_result.all.return_value = [
        ("student-old", now_utc - timedelta(days=4)),
    ]
    mock_session.execute.return_value = mock_result

    class FakeCtx:
        async def __aenter__(self):
            return mock_session

        async def __aexit__(self, *args):
            return None

    with patch("app.services.notifications.db_session", return_value=FakeCtx()):
        res = await notif_svc._get_inactivity_reminder_candidates(
            now_utc=now_utc,
            tz=tz,
            local_date=local_date,
            inactivity_days=3,
            cooldown_days=7,
            excluded_user_ids=set(),
        )

    assert res == {"student-old": 4}


async def test_internal_daily_notifications_endpoint_secret_auth():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # 1. Missing secret -> 401
        with patch(
            "app.api.v1.endpoints.internal.get_settings",
            return_value=Settings(cron_secret="top-secret-cron-key"),
        ):
            r1 = await client.post("/api/v1/internal/notifications/daily")
            assert r1.status_code == 401

            # 2. Wrong secret -> 401
            r2 = await client.post(
                "/api/v1/internal/notifications/daily",
                headers={"X-Cron-Secret": "wrong-key"},
            )
            assert r2.status_code == 401

            # 3. Valid secret -> 200
            with patch(
                "app.api.v1.endpoints.internal.run_daily_notifications",
                AsyncMock(
                    return_value={
                        "local_date": "2026-12-08",
                        "timezone": "Africa/Lagos",
                        "kind": "all",
                        "evaluated": 1,
                        "due": 1,
                        "due_by_kind": {"recall_due": 1},
                        "sent": 1,
                        "skipped": 0,
                        "skipped_by_reason": {},
                        "failed": 0,
                        "failed_by_error_code": {},
                        "purged_tokens": 0,
                    }
                ),
            ) as mock_run:
                r3 = await client.post(
                    "/api/v1/internal/notifications/daily",
                    headers={"X-Cron-Secret": "top-secret-cron-key"},
                )
                assert r3.status_code == 200
                assert r3.json()["sent"] == 1
                mock_run.assert_awaited_once_with(kind="all")

        # 4. Unconfigured server secret rejects all requests
        with patch(
            "app.api.v1.endpoints.internal.get_settings",
            return_value=Settings(cron_secret=""),
        ):
            r4 = await client.post(
                "/api/v1/internal/notifications/daily",
                headers={"X-Cron-Secret": "anything"},
            )
            assert r4.status_code == 401


async def test_test_notification_endpoint_removed():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        res = await client.post("/api/v1/students/test-notification")
        assert res.status_code in (404, 405)
