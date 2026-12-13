"""Client IP resolution shared by the rate limiter, the sign-in throttle and the audit log.

Behind a reverse proxy the real client address comes from X-Forwarded-For. A client can put anything in that header, so
only the entries added by OUR proxies may be believed: app.py wraps the WSGI app in werkzeug's ProxyFix (see
``trusted_proxy_hops``), which takes the Nth entry from the RIGHT and writes it into ``request.remote_addr``. This module
therefore never parses X-Forwarded-For itself: a spoofed leftmost entry is never used.
"""
from __future__ import annotations

import os

from flask import request

_OFF = {"", "0", "false", "no", "off"}


def trusted_proxy_hops() -> int:
    """Number of trusted reverse-proxy hops in front of the app (0 = no proxy, forwarded headers are ignored).

    TRUSTED_PROXY=<positive int> -> that many hops; any other non-empty value ("1", "true", "yes", ...) -> 1 hop;
    unset / empty / "0" / "false" / "no" / "off" -> 0.
    """
    raw = os.environ.get("TRUSTED_PROXY", "").strip().lower()
    if raw in _OFF:
        return 0
    try:
        hops = int(raw)
    except ValueError:
        return 1
    return hops if hops > 0 else 1


def install_proxy_fix(flask_app) -> int:
    """Wrap ``flask_app.wsgi_app`` in ProxyFix when TRUSTED_PROXY is set; returns the number of trusted hops (0 = none).

    x_for / x_proto = hops: the real client address and scheme (so url_for(_external=True) / OAuth redirects are https and
    request.is_secure is right). x_host = 0: the Host header is never taken from a forwarded header.
    """
    hops = trusted_proxy_hops()
    if hops:
        from werkzeug.middleware.proxy_fix import ProxyFix

        flask_app.wsgi_app = ProxyFix(flask_app.wsgi_app, x_for=hops, x_proto=hops, x_host=0, x_port=0, x_prefix=0)
    return hops


def get_client_ip() -> str:
    """Return the client IP ('' when unknown): ``request.remote_addr`` only.

    With TRUSTED_PROXY set, ProxyFix (installed in app.py) has already replaced remote_addr with the address the trusted
    proxy saw; without it remote_addr is the TCP peer. X-Forwarded-For is never read here.
    """
    return request.remote_addr or ""
