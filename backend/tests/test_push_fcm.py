from __future__ import annotations

from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from firebase_admin import exceptions as firebase_exceptions
from firebase_admin import messaging

from app.core.config import Settings
from app.services.fcm import (
    is_invalid_token_exception,
    register_token,
    send_multicast_fcm,
    unregister_token,
)
from app.services.push import send_daily_recall_push, send_streak_warning_push
from app.worker import WorkerSettings


class _FakeSessionCtx:
    def __init__(self, session):
        self._session = session

    async def __aenter__(self):
        return self._session

    async def __aexit__(self, exc_type, exc, tb):
        return None


@pytest.mark.asyncio
async def test_register_and_unregister_token_upsert_and_cap():
    mock_session = AsyncMock()
    # First call: pg_insert upsert -> None; second: 90d delete -> None;
    # third: select ordered IDs returns 6 IDs so cap=5 deletes 1 excess token.
    ordered_result = MagicMock()
    ordered_result.scalars.return_value.all.return_value = [
        "id-1",
        "id-2",
        "id-3",
        "id-4",
        "id-5",
        "id-6",
    ]
    mock_session.execute.side_effect = [
        MagicMock(),  # upsert
        MagicMock(),  # 90-day prune
        ordered_result,  # select ordered token IDs
        MagicMock(),  # delete excess token IDs
    ]

    with (
        patch("app.services.fcm.db_session", return_value=_FakeSessionCtx(mock_session)),
        patch(
            "app.services.fcm.get_settings",
            return_value=Settings(fcm_max_tokens_per_user=5),
        ),
    ):
        await register_token(
            user_id="user-123", fcm_token="  token-abc  ", device_type="web"
        )
        assert mock_session.commit.called
        assert mock_session.execute.call_count == 4

        mock_session.reset_mock()
        mock_session.execute.side_effect = [MagicMock()]
        await unregister_token(fcm_token="token-abc", user_id="user-123")
        assert mock_session.commit.called
        assert mock_session.execute.call_count == 1


@pytest.mark.asyncio
async def test_send_multicast_fcm_no_tokens():
    mock_session = AsyncMock()
    mock_result = MagicMock()
    mock_result.scalars.return_value.all.return_value = []
    mock_session.execute.return_value = mock_result

    with patch(
        "app.services.fcm.db_session", return_value=_FakeSessionCtx(mock_session)
    ):
        res = await send_multicast_fcm(
            user_ids=["non-existent-user"],
            title="Test Title",
            body="Test Body",
        )
        assert res["status"] == "skipped"
        assert res["reason"] == "no registered devices"
        assert res["success_count"] == 0


@pytest.mark.asyncio
async def test_send_multicast_fcm_data_only_and_invalid_token_cleanup():
    # Two rows with duplicate token + one dead token -> deduped to 2 sends, 1 purged
    records = [
        SimpleNamespace(id="rec-1", fcm_token="valid-tok-1", user_id="user-1"),
        SimpleNamespace(id="rec-1-dup", fcm_token="valid-tok-1", user_id="user-1"),
        SimpleNamespace(id="rec-2", fcm_token="dead-tok-2", user_id="user-1"),
    ]
    select_session = AsyncMock()
    select_result = MagicMock()
    select_result.scalars.return_value.all.return_value = records
    select_session.execute.return_value = select_result

    purge_session = AsyncMock()
    purge_session.execute.return_value = MagicMock()

    sent_messages: list[messaging.MulticastMessage] = []

    def fake_fcm_sender(msg: messaging.MulticastMessage):
        sent_messages.append(msg)
        ok_item = SimpleNamespace(success=True, exception=None)
        dead_item = SimpleNamespace(
            success=False,
            exception=messaging.UnregisteredError("Requested entity was not found."),
        )
        return SimpleNamespace(
            success_count=1,
            failure_count=1,
            responses=[ok_item, dead_item],
        )

    with (
        patch(
            "app.services.fcm.db_session",
            side_effect=[
                _FakeSessionCtx(select_session),
                _FakeSessionCtx(purge_session),
            ],
        ),
        patch(
            "app.services.fcm.get_settings",
            return_value=Settings(frontend_url="https://recallr.org"),
        ),
    ):
        res = await send_multicast_fcm(
            user_ids=["user-1"],
            title="Daily Review Reminder",
            body="You have 2 topics due for review.",
            data={
                "type": "recall_due",
                "link": "/student/review",
                "tag": "recall_due:2026-12-08",
            },
            fcm_sender=fake_fcm_sender,
        )

    assert len(sent_messages) == 1
    msg = sent_messages[0]
    assert msg.tokens == ["valid-tok-1", "dead-tok-2"]
    assert msg.notification is None
    assert msg.webpush is not None
    assert msg.webpush.notification is None
    assert msg.webpush.fcm_options.link == "https://recallr.org/student/review"
    assert msg.data["title"] == "Daily Review Reminder"
    assert msg.data["body"] == "You have 2 topics due for review."
    assert msg.data["tag"] == "recall_due:2026-12-08"

    assert res["success_count"] == 1
    assert res["failure_count"] == 1
    assert res["purged_count"] == 1
    assert res["error_codes"] == {"unregistered": 1}
    assert purge_session.commit.called


@pytest.mark.asyncio
async def test_send_multicast_fcm_dry_run_does_not_report_success():
    records = [SimpleNamespace(id="rec-1", fcm_token="tok-1", user_id="user-1")]
    select_session = AsyncMock()
    select_result = MagicMock()
    select_result.scalars.return_value.all.return_value = records
    select_session.execute.return_value = select_result

    with (
        patch(
            "app.services.fcm.db_session",
            return_value=_FakeSessionCtx(select_session),
        ),
        patch("app.services.fcm.firebase_initialized", False),
    ):
        res = await send_multicast_fcm(
            user_ids=["user-1"],
            title="Daily Review Reminder",
            body="You have 1 topic due for review.",
        )

    assert res["status"] == "dry_run"
    assert res["dry_run"] is True
    assert res["success_count"] == 0
    assert res["error_codes"] == {"fcm_not_configured": 1}


def test_is_invalid_token_exception_variants():
    assert is_invalid_token_exception(messaging.UnregisteredError("not found"))
    assert is_invalid_token_exception(messaging.SenderIdMismatchError("mismatch"))
    err = SimpleNamespace(code="messaging/registration-token-not-registered")
    assert is_invalid_token_exception(err)  # type: ignore[arg-type]
    assert not is_invalid_token_exception(
        firebase_exceptions.UnavailableError("temp outage")
    )


@pytest.mark.asyncio
async def test_onesignal_recall_and_streak_push_payloads():
    mock_response = MagicMock()
    mock_response.status_code = 200
    mock_response.raise_for_status.return_value = None
    mock_response.json.return_value = {"id": "onesignal-123", "recipients": 1}

    mock_client = AsyncMock()
    mock_client.post.return_value = mock_response

    res_recall = await send_daily_recall_push(
        user_id="user-1",
        topic_titles=["Maths", "Physics"],
        client=mock_client,
    )
    assert res_recall == {"id": "onesignal-123", "recipients": 1}
    assert mock_client.post.called

    mock_client.reset_mock()
    res_streak = await send_streak_warning_push(
        user_id="user-2",
        streak_count=5,
        display_name="Alex",
        client=mock_client,
    )
    assert res_streak == {"id": "onesignal-123", "recipients": 1}
    assert mock_client.post.called


def test_arq_worker_settings_configuration():
    assert len(WorkerSettings.functions) == 2
    assert len(WorkerSettings.cron_jobs) == 2
