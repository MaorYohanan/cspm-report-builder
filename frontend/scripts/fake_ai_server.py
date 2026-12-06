"""Fake-AI launcher for the Phase 7 real-browser check (`frontend/scripts/check-phase7-live.mjs`).

Runs the REAL Flask app (`app.py`, unchanged) with a deterministic fake Gemini plugged into `backend.routes.ai._gemini_service`, on top of the
no-network guard of `fake_wiz_server.py` (this file imports it: both are copied next to each other, with `wiz_fixture_synth.py`, into a TEMP directory by the check
script). NOTHING under `backend/` or `app.py` is edited. It never runs against the repository tree or the real database.

What the fake answers (the routes keep their own validation, the model is only replaced):
  generate_exec_summary   "FAKE SUMMARY <k> for <client>: <n> findings, first: <title>"            (k = running counter, so a regenerate differs)
  generate_key_topics     three lines "FAKE TOPIC <k>.1 ..." (one string, one topic per line, like the real service)
  generate_regression_trend   "FAKE TREND <k>: <zombies> zombies, risk <risk>"
  generate_diff_summary   "FAKE DIFF <k>"
Control file (the same JSON file `fake_wiz_server.py` reads, FAKE_WIZ_CTL, re-read on every call):
  aiFail   "upstream" -> the fake raises RuntimeError (the route answers 502)      "ratelimit" -> RuntimeError("429 ...") (502 as well, like all models limited)
  ai       false      -> only the capability flag of /api/health flips (`ai_enabled: false`); handled by fake_wiz_server
Every call is recorded in FAKE_WIZ_LOG as {call:"gemini", kind, n, ...} (the script reads the log to prove WHAT was sent: counts, no acknowledged findings).

Environment: PORT (8772 / 8773 only), FAKE_WIZ_MODE (default `unconfigured`: no Wiz at all), FAKE_WIZ_VIEWER_EMAIL / FAKE_WIZ_COOKIE_FILE (OAuth viewer helper of fake_wiz_server).
"""
from __future__ import annotations

import os
import sys
import threading

os.environ.setdefault("FAKE_WIZ_MODE", "unconfigured")
os.environ["FAKE_WIZ_AI"] = "1"

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import fake_wiz_server as F  # noqa: E402  (blocks the network, sets the fake keys, imports the app)

PORT = F.PORT
if PORT in (8080, 8774, 8775):
    raise SystemExit(f"refusing to listen on {PORT} (not this script's port)")

_lock = threading.Lock()
_counter = [0]


def _next() -> int:
    with _lock:
        _counter[0] += 1
        return _counter[0]


def _maybe_fail() -> None:
    mode = F.ctl().get("aiFail")
    if mode == "upstream":
        raise RuntimeError("fake upstream failure")
    if mode == "ratelimit":
        raise RuntimeError("fake: all models are rate limited (429)")


class FakeAi:
    """Same method names and return shapes as backend.services.GeminiService (see backend/routes/ai.py)."""

    def summarize_remediation(self, title="", description="", remediation="", model="fake-model"):
        F.log(call="gemini", kind="summarize", title=title)
        return f"- Fake summary for: {title or 'finding'}\n- Second fake point", model

    def improve_text(self, text="", field_context="", model="fake-model"):
        return text, model

    def generate_exec_summary(self, findings, client="", model="fake-model"):
        _maybe_fail()
        k = _next()
        titles = [f.get("title", "") for f in findings]
        F.log(call="gemini", kind="exec-summary", n=len(findings), client=client, model=model, titles=titles[:20], severities=[f.get("severity", "") for f in findings][:20])
        return f"FAKE SUMMARY {k} for {client or 'the client'}: {len(findings)} findings, first: {titles[0] if titles else ''}", model

    def generate_key_topics(self, findings, client="", model="fake-model"):
        _maybe_fail()
        k = _next()
        F.log(call="gemini", kind="key-topics", n=len(findings), client=client, model=model, titles=[f.get("title", "") for f in findings][:20])
        return "\n".join(f"FAKE TOPIC {k}.{i} about {len(findings)} findings" for i in (1, 2, 3)), model

    def generate_regression_trend(self, prev_snapshot_data=None, curr_findings=None, zombies=None, curr_risk_score=None, model="fake-model"):
        _maybe_fail()
        k = _next()
        F.log(call="gemini", kind="regression-trend", prev=len((prev_snapshot_data or {}).get("findings", [])), curr=len(curr_findings or []), zombies=[z.get("title", "") for z in (zombies or [])], model=model)
        return f"FAKE TREND {k}: {len(zombies or [])} zombies, risk {curr_risk_score}", model

    def generate_diff_summary(self, **kwargs):
        _maybe_fail()
        k = _next()
        F.log(call="gemini", kind="diff-summary", **{key: v for key, v in kwargs.items() if isinstance(v, (int, float, str))})
        return f"FAKE DIFF {k}", kwargs.get("model", "fake-model")


import backend.routes.ai as ai_routes  # noqa: E402

ai_routes._gemini_service = FakeAi()

if __name__ == "__main__":
    F.app_module.app.run(host="127.0.0.1", port=PORT, debug=False, threaded=True, use_reloader=False)
