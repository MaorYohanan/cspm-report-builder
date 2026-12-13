"""Shared retention settings for files kept on disk (output PDFs, uploaded states).

One reader per setting so the startup cleanup (app.py), the /api/health flag and the per-render PDF retention
(routes/reports.py) always agree. Values are read from the environment at call time; a missing, malformed or
negative value falls back to the default (a typo must not silently disable a limit).
"""
from __future__ import annotations

import os

DEFAULT_CLEANUP_DAYS = 30


def cleanup_days() -> int:
    """Age limit for output files in days (env CLEANUP_DAYS, default 30). 0 disables the age rule only."""
    raw = os.environ.get("CLEANUP_DAYS")
    if raw is None or not raw.strip():
        return DEFAULT_CLEANUP_DAYS
    try:
        return max(int(raw), 0)
    except ValueError:
        return DEFAULT_CLEANUP_DAYS


def max_total_bytes(env_name: str, default_mb: int) -> int:
    """Total-size cap in bytes from an env var holding megabytes (e.g. STATES_MAX_TOTAL_MB); a bad value uses the default."""
    raw = os.environ.get(env_name)
    try:
        mb = int(raw) if raw is not None and raw.strip() else default_mb
    except ValueError:
        mb = default_mb
    if mb <= 0:
        mb = default_mb
    return mb * 1024 * 1024
