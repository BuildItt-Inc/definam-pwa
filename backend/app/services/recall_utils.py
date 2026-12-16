"""Shared helpers for recall queue eligibility checks."""

from __future__ import annotations

from typing import Any


def is_valid_recall_questions(recall_qs: Any) -> bool:
    """Return True when recall_questions has both non-empty question and model_answer."""
    if not isinstance(recall_qs, dict):
        return False
    return bool(recall_qs.get("question") and recall_qs.get("model_answer"))
