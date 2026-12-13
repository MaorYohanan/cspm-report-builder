"""Gunicorn configuration — applied automatically when Gunicorn starts.

Ensures structured JSON logging is active in every worker process
after Gunicorn has finished setting up its own loggers.
"""
import os

# Bind / workers picked up from environment or sensible defaults
bind = f"0.0.0.0:{os.environ.get('PORT', '8080')}"
workers = int(os.environ.get("GUNICORN_WORKERS", "1"))
threads = int(os.environ.get("GUNICORN_THREADS", "4"))
worker_class = "gthread"
timeout = 120  # PDF rendering can be slow

# No max_requests / max_requests_jitter on purpose: a worker recycle would kill running scan threads and reset the
# in-memory sign-in throttles and rate limits.

# Request size limits (gunicorn defaults, set explicitly so they are visible and reviewed).
limit_request_line = 8190
limit_request_fields = 100
limit_request_field_size = 8190

# Heartbeat files in RAM: avoids worker timeouts when the container's disk-backed /tmp is slow (gunicorn docs, "worker_tmp_dir").
if os.path.isdir("/dev/shm") and os.access("/dev/shm", os.W_OK):
    worker_tmp_dir = "/dev/shm"


def post_fork(server, worker):  # noqa: ARG001
    """Re-apply JSON logging after Gunicorn overwrites the root logger."""
    from backend.logging_config import configure_logging
    configure_logging(debug=False)
