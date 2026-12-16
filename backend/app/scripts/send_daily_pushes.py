"""Legacy wrapper delegating to app.services.notifications."""

from __future__ import annotations

import asyncio
import logging

from app.services.notifications import (
    KIND_INACTIVITY_REMINDER,
    KIND_RECALL_DUE,
    KIND_STREAK_REMINDER,
    run_daily_notifications,
)

logging.basicConfig(level=logging.INFO)


async def process_recall_notifications() -> dict:
    """Send daily recall queue reminders."""
    return await run_daily_notifications(kind=KIND_RECALL_DUE)


async def process_streak_notifications() -> dict:
    """Send daily streak reminders."""
    return await run_daily_notifications(kind=KIND_STREAK_REMINDER)


async def process_inactivity_notifications() -> dict:
    """Send inactivity re-engagement reminders."""
    return await run_daily_notifications(kind=KIND_INACTIVITY_REMINDER)


async def main() -> None:
    await run_daily_notifications(kind="all")


if __name__ == "__main__":
    asyncio.run(main())
