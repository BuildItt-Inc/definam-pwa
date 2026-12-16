"""Operator CLI to send a single test FCM push notification to a user ID.

Usage (from backend/):
    uv run python -m scripts.send_test_notification <user_id>
"""

from __future__ import annotations

import argparse
import asyncio
import json
import sys
import uuid

from app.services.fcm import firebase_initialized, send_multicast_fcm


def _parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Send one test FCM push notification to a given user ID."
    )
    parser.add_argument("user_id", help="Target user UUID")
    parser.add_argument(
        "--title",
        default="Recall Review Reminder",
        help="Notification title",
    )
    parser.add_argument(
        "--body",
        default="You have topics due for review.",
        help="Notification body",
    )
    parser.add_argument(
        "--link",
        default="/student/review",
        help="Target path opened when the notification is tapped",
    )
    return parser.parse_args(argv)


async def _run(args: argparse.Namespace) -> int:
    try:
        uuid.UUID(args.user_id)
    except ValueError:
        print(f"Invalid user_id UUID: {args.user_id}", file=sys.stderr)
        return 2

    if not firebase_initialized:
        print(
            "Warning: Firebase Admin SDK is not configured; running in dry-run mode.",
            file=sys.stderr,
        )

    result = await send_multicast_fcm(
        user_ids=[args.user_id],
        title=args.title,
        body=args.body,
        data={
            "type": "recall_due",
            "link": args.link,
            "tag": "recall_due:operator-test",
        },
    )
    print(json.dumps(result, sort_keys=True))
    return 0 if result.get("failure_count", 0) == 0 else 1


def main(argv: list[str] | None = None) -> int:
    args = _parse_args(argv)
    return asyncio.run(_run(args))


if __name__ == "__main__":
    raise SystemExit(main())
