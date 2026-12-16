"""CLI entrypoint for scheduled daily push notifications.

Intended for Coolify Scheduled Tasks or cron inside the backend container:
    python -m scripts.send_daily_notifications
"""

from __future__ import annotations

import argparse
import asyncio
import json
import logging

from app.services.notifications import NotificationKind, run_daily_notifications

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")


def _parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Run idempotent daily push notifications."
    )
    parser.add_argument(
        "--kind",
        choices=("all", "recall_due", "streak_reminder", "inactivity_reminder"),
        default="all",
        help="Notification kind to evaluate and send (default: all)",
    )
    return parser.parse_args(argv)


async def _run(kind: NotificationKind) -> int:
    summary = await run_daily_notifications(kind=kind)
    print(json.dumps(summary, sort_keys=True))
    return 0


def main(argv: list[str] | None = None) -> int:
    args = _parse_args(argv)
    return asyncio.run(_run(args.kind))


if __name__ == "__main__":
    raise SystemExit(main())
