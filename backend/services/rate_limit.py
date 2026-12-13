"""Small in-memory per-key rate limiter for the AI routes (audit M9): every Gemini call costs money.

Sliding window, thread-safe, per process, bounded memory (expired keys are pruned; past ``max_keys`` the least recently
used half is dropped). A REFUSED request is not recorded, so a client that keeps retrying is let in again exactly one
window after its last ALLOWED request, not later.
"""
from __future__ import annotations

import functools
import threading
import time

from flask import jsonify, session

from backend.services.client_ip import get_client_ip

AI_RATE_LIMITED_BODY = {"error": "Too many AI requests, try again later", "code": "ai_rate_limited"}


class RateLimiter:
    def __init__(self, max_events: int, window_seconds: float, max_keys: int = 5000) -> None:
        self.max_events = max_events
        self.window = window_seconds
        self.max_keys = max_keys
        self._hits: dict[str, list[float]] = {}
        self._lock = threading.Lock()

    def allow(self, key: str) -> bool:
        """Record one event for ``key`` and return True, or return False (recording nothing) when the window is full."""
        now = time.monotonic()
        with self._lock:
            if len(self._hits) >= self.max_keys and key not in self._hits:
                self._sweep(now)
            hits = [t for t in self._hits.get(key, ()) if t > now - self.window]
            if len(hits) >= self.max_events:
                self._hits[key] = hits
                return False
            hits.append(now)
            self._hits[key] = hits
            return True

    def _sweep(self, now: float) -> None:
        for k in [k for k, v in self._hits.items() if not v or v[-1] <= now - self.window]:
            del self._hits[k]
        if len(self._hits) >= self.max_keys:
            oldest_first = sorted(self._hits, key=lambda k: self._hits[k][-1])
            for k in oldest_first[: max(1, len(oldest_first) // 2)]:
                del self._hits[k]

    def clear(self) -> None:
        with self._lock:
            self._hits.clear()


# Duplicate detection can fan out to ~100 Gemini calls per request; the other AI endpoints make one call each.
duplicate_detection = RateLimiter(5, 10 * 60)
ai_requests = RateLimiter(30, 10 * 60)


def user_key() -> str:
    """The signed-in user's email; a bearer-token / auth-disabled caller falls back to the client address."""
    email = session.get("user_email")
    return f"user:{email}" if email else f"ip:{get_client_ip() or 'unknown'}"


def too_many_ai_requests():
    """The 429 response of every rate-limited AI route."""
    return jsonify(AI_RATE_LIMITED_BODY), 429


def rate_limited(limiter_name: str):
    """Route decorator (put it under ``@require_role``): 429 when the caller used up the named limiter's window.
    ``limiter_name`` is looked up at call time (a module attribute), so tests can swap the limiter."""
    def decorator(f):
        @functools.wraps(f)
        def wrapped(*args, **kwargs):
            if not globals()[limiter_name].allow(user_key()):
                return too_many_ai_requests()
            return f(*args, **kwargs)
        return wrapped
    return decorator
