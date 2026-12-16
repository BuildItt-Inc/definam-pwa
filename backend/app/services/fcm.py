from __future__ import annotations

import json
import logging
import os
import uuid
from collections import Counter
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from typing import Any

import firebase_admin
from firebase_admin import credentials, messaging
from firebase_admin import exceptions as firebase_exceptions
from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert as pg_insert

from app.core.config import get_settings
from app.db.database import db_session
from app.db.models import UserNotificationToken

logger = logging.getLogger(__name__)

_INVALID_TOKEN_CODES = frozenset(
    {
        "messaging/invalid-argument",
        "messaging/registration-token-not-registered",
        "messaging/mismatched-credential",
        "UNREGISTERED",
        "INVALID_ARGUMENT",
        "SENDER_ID_MISMATCH",
    }
)

# ── Initialize Firebase App ───────────────────────────────────────────────
firebase_initialized = False

try:
    if not firebase_admin._apps:
        settings = get_settings()
        cred_path = settings.firebase_credentials_path or os.environ.get(
            "FIREBASE_CREDENTIALS"
        )
        cred_json = settings.firebase_service_account_json or os.environ.get(
            "FIREBASE_SERVICE_ACCOUNT_JSON"
        )

        if cred_path and os.path.exists(cred_path):
            cred = credentials.Certificate(cred_path)
            firebase_admin.initialize_app(cred)
            firebase_initialized = True
            logger.info("Firebase Admin SDK initialized from credentials file.")
        elif cred_json:
            try:
                raw_str = cred_json.strip()
                if not raw_str.startswith("{"):
                    import base64

                    raw_str = base64.b64decode(raw_str).decode("utf-8")
                parsed_json = json.loads(raw_str)
                cred = credentials.Certificate(parsed_json)
                firebase_admin.initialize_app(cred)
                firebase_initialized = True
                logger.info(
                    "Firebase Admin SDK initialized from JSON environment variable."
                )
            except Exception as json_err:
                logger.error(
                    "Failed to parse FIREBASE_SERVICE_ACCOUNT_JSON: %s", json_err
                )
        else:
            # Fallback to default application credentials if available
            try:
                firebase_admin.initialize_app()
                firebase_initialized = True
                logger.info(
                    "Firebase Admin SDK initialized with Application Default Credentials."
                )
            except Exception:
                logger.warning(
                    "No valid Firebase credentials found. FCM running in DRY RUN mode."
                )
    else:
        firebase_initialized = True
except Exception as e:
    logger.error("Error during Firebase Admin SDK initialization: %s", e)


# ── Helpers ────────────────────────────────────────────────────────────────


def extract_fcm_error_code(exc: BaseException | None) -> str:
    """Return a concise, token-safe error code string for an FCM send exception."""
    if exc is None:
        return "unknown_error"
    if isinstance(exc, messaging.UnregisteredError):
        return "unregistered"
    if isinstance(exc, messaging.SenderIdMismatchError):
        return "sender_id_mismatch"
    if isinstance(exc, messaging.QuotaExceededError):
        return "quota_exceeded"
    if isinstance(exc, messaging.ThirdPartyAuthError):
        return "third_party_auth_error"
    if isinstance(exc, firebase_exceptions.UnavailableError):
        return "unavailable"
    if isinstance(exc, firebase_exceptions.InvalidArgumentError):
        return "invalid_argument"

    code = getattr(exc, "code", None)
    if isinstance(code, str) and code.strip():
        return code.strip().lower().replace("/", "_")
    return type(exc).__name__.lower()


def is_invalid_token_exception(exc: BaseException | None) -> bool:
    """Return True if FCM reported that the registration token is invalid or dead."""
    if exc is None:
        return False
    if isinstance(exc, (messaging.UnregisteredError, messaging.SenderIdMismatchError)):
        return True

    code = getattr(exc, "code", None)
    if isinstance(code, str) and code in _INVALID_TOKEN_CODES:
        return True

    msg = str(exc).lower()
    if (
        isinstance(exc, (ValueError, firebase_exceptions.InvalidArgumentError))
        and "token" in msg
    ):
        return True
    return any(
        needle in msg
        for needle in (
            "requested entity was not found",
            "not a valid fcm registration token",
            "registration-token-not-registered",
            "unregistered",
        )
    )


def _build_fcm_message(
    *,
    title: str,
    body: str,
    data: dict[str, str] | None,
    tokens: list[str],
    frontend_url: str,
) -> messaging.MulticastMessage:
    """Build a data-only Webpush MulticastMessage so the SW controls display once."""
    clean_data = {str(k): str(v) for k, v in (data or {}).items()}
    target_path = clean_data.get("link") or "/student/review"
    if not target_path.startswith("/") and not target_path.startswith("http"):
        target_path = "/" + target_path

    clean_data["link"] = target_path
    clean_data["title"] = title
    clean_data["body"] = body
    clean_data.setdefault("type", "recall_due")
    clean_data.setdefault("tag", clean_data["type"])

    base_url = frontend_url.rstrip("/")
    icon_url = (
        f"{base_url}/icons/icon-192.png"
        if base_url.startswith("https://")
        else "/icons/icon-192.png"
    )
    clean_data.setdefault("icon", icon_url)

    fcm_link: str | None = None
    if target_path.startswith("https://"):
        fcm_link = target_path
    elif base_url.startswith("https://"):
        fcm_link = f"{base_url}{target_path}"

    fcm_options = messaging.WebpushFCMOptions(link=fcm_link) if fcm_link else None
    webpush_config = messaging.WebpushConfig(
        headers={"Urgency": "high", "TTL": "86400"},
        fcm_options=fcm_options,
    )

    return messaging.MulticastMessage(
        webpush=webpush_config,
        data=clean_data,
        tokens=tokens,
    )


# ── FCM Operations ─────────────────────────────────────────────────────────


async def register_token(
    user_id: str,
    fcm_token: str,
    device_type: str | None = None,
    *,
    max_tokens_per_user: int | None = None,
) -> None:
    """Upsert an FCM token by unique token string and enforce per-user hygiene."""
    cleaned_token = fcm_token.strip()
    if not cleaned_token:
        return

    settings = get_settings()
    token_cap = (
        max_tokens_per_user
        if max_tokens_per_user is not None
        else max(1, settings.fcm_max_tokens_per_user)
    )
    now = datetime.now(tz=UTC)
    ninety_days_ago = now - timedelta(days=90)

    async with db_session() as session:
        upsert_stmt = (
            pg_insert(UserNotificationToken)
            .values(
                id=str(uuid.uuid4()),
                user_id=user_id,
                fcm_token=cleaned_token,
                device_type=device_type,
                created_at=now,
                last_used_at=now,
            )
            .on_conflict_do_update(
                index_elements=["fcm_token"],
                set_={
                    "user_id": user_id,
                    "device_type": device_type,
                    "last_used_at": now,
                },
            )
        )
        await session.execute(upsert_stmt)

        # Prune tokens that have not been refreshed in 90 days
        await session.execute(
            delete(UserNotificationToken).where(
                UserNotificationToken.user_id == user_id,
                UserNotificationToken.fcm_token != cleaned_token,
                UserNotificationToken.last_used_at < ninety_days_ago,
            )
        )

        # Cap total tokens per user, keeping the most recently used
        token_ids_result = await session.execute(
            select(UserNotificationToken.id)
            .where(UserNotificationToken.user_id == user_id)
            .order_by(
                UserNotificationToken.last_used_at.desc(),
                UserNotificationToken.created_at.desc(),
            )
        )
        ordered_ids = list(token_ids_result.scalars().all())
        if len(ordered_ids) > token_cap:
            excess_ids = ordered_ids[token_cap:]
            await session.execute(
                delete(UserNotificationToken).where(
                    UserNotificationToken.id.in_(excess_ids)
                )
            )

        await session.commit()
        logger.info("FCM token registered/updated for user %s.", user_id)


async def unregister_token(fcm_token: str, user_id: str | None = None) -> None:
    """Explicitly remove an FCM token from the database (e.g. on logout)."""
    cleaned_token = fcm_token.strip()
    if not cleaned_token:
        return

    async with db_session() as session:
        stmt = delete(UserNotificationToken).where(
            UserNotificationToken.fcm_token == cleaned_token
        )
        if user_id is not None:
            stmt = stmt.where(UserNotificationToken.user_id == user_id)
        await session.execute(stmt)
        await session.commit()
        logger.info("FCM token unregistered.")


async def send_multicast_fcm(
    user_ids: list[str],
    title: str,
    body: str,
    data: dict[str, str] | None = None,
    *,
    fcm_sender: Callable[[messaging.MulticastMessage], Any] | None = None,
) -> dict[str, Any]:
    """Send a data-only push notification to all active devices of given users.

    Automatically purges invalid or unregistered tokens from the database.
    """
    if not user_ids:
        return {
            "status": "skipped",
            "reason": "no users",
            "success_count": 0,
            "failure_count": 0,
            "purged_count": 0,
            "error_codes": {},
            "dry_run": False,
        }

    async with db_session() as session:
        stmt = select(UserNotificationToken).where(
            UserNotificationToken.user_id.in_(user_ids)
        )
        tokens_result = list((await session.execute(stmt)).scalars().all())

    if not tokens_result:
        return {
            "status": "skipped",
            "reason": "no registered devices",
            "success_count": 0,
            "failure_count": 0,
            "purged_count": 0,
            "error_codes": {},
            "dry_run": False,
        }

    seen_tokens: set[str] = set()
    token_records: list[dict[str, str]] = []
    for r in tokens_result:
        if r.fcm_token not in seen_tokens:
            seen_tokens.add(r.fcm_token)
            token_records.append(
                {"id": r.id, "token": r.fcm_token, "user_id": r.user_id}
            )

    tokens = [r["token"] for r in token_records]

    if fcm_sender is None and not firebase_initialized:
        logger.info(
            "[DRY RUN FCM] Skipping send to %d device(s); Firebase credentials not configured.",
            len(tokens),
        )
        return {
            "status": "dry_run",
            "dry_run": True,
            "success_count": 0,
            "failure_count": 0,
            "purged_count": 0,
            "error_codes": {"fcm_not_configured": len(tokens)},
        }

    sender = fcm_sender or messaging.send_each_for_multicast
    settings = get_settings()
    frontend_url = settings.frontend_url or ""

    success_count = 0
    failure_count = 0
    tokens_to_remove: list[str] = []
    error_counts: Counter[str] = Counter()

    for i in range(0, len(tokens), 500):
        batch_tokens = tokens[i : i + 500]
        batch_records = token_records[i : i + 500]

        try:
            message = _build_fcm_message(
                title=title,
                body=body,
                data=data,
                tokens=batch_tokens,
                frontend_url=frontend_url,
            )
            response = sender(message)
            success_count += response.success_count
            failure_count += response.failure_count

            for index, response_item in enumerate(response.responses):
                if not response_item.success:
                    token = batch_tokens[index]
                    record_id = batch_records[index]["id"]
                    exc = response_item.exception
                    err_code = extract_fcm_error_code(exc)
                    error_counts[err_code] += 1
                    logger.warning(
                        "FCM send failed for token record %s: error_code=%s",
                        record_id,
                        err_code,
                    )
                    if is_invalid_token_exception(exc):
                        tokens_to_remove.append(token)
        except Exception as e:
            err_code = extract_fcm_error_code(e)
            error_counts[err_code] += len(batch_tokens)
            failure_count += len(batch_tokens)
            logger.error(
                "Critical error during multicast FCM sending: error_code=%s",
                err_code,
            )

    if tokens_to_remove:
        async with db_session() as session:
            await session.execute(
                delete(UserNotificationToken).where(
                    UserNotificationToken.fcm_token.in_(tokens_to_remove)
                )
            )
            await session.commit()
        logger.info("Purged %d invalid/unregistered FCM token(s).", len(tokens_to_remove))

    return {
        "status": "completed",
        "dry_run": False,
        "success_count": success_count,
        "failure_count": failure_count,
        "purged_count": len(tokens_to_remove),
        "error_codes": dict(error_counts),
    }
