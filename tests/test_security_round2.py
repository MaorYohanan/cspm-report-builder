"""Security audit 2026-12-13, round 2 (N2, N3, N6, N7, N8, N11, M9/M12 residuals, L1/L2 residuals).

No Wiz or Gemini network access and no browser: services are faked, every directory is a tmp dir.
(The sign-in throttle tests of N2 live next to the others in test_security_auth_hardening.py.)
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
import time
from datetime import UTC, datetime
from pathlib import Path

import pytest
from flask import Flask

import backend.routes.ai as ai_mod
import backend.routes.files as files_mod
import backend.routes.pipeline as pl
import backend.routes.reports as reports_mod
import backend.routes.wiz as wiz_mod
from backend.database import db
from backend.models import Finding, Product, ReportSnapshot
from backend.routes.files import files_bp, init_directories
from backend.routes.products import products_bp
from backend.services import rate_limit, retention
from backend.services.auth_service import production_mode_reason
from backend.services.wiz_service import check_readonly_graphql

ROOT = Path(__file__).resolve().parent.parent


@pytest.fixture
def app(tmp_path):
    application = Flask(__name__, template_folder=str(ROOT / "templates"))
    application.config.update(TESTING=True, SECRET_KEY="test", SQLALCHEMY_DATABASE_URI="sqlite:///:memory:",
                              SQLALCHEMY_TRACK_MODIFICATIONS=False)
    db.init_app(application)
    states, outputs = tmp_path / "states", tmp_path / "output"
    states.mkdir()
    outputs.mkdir()
    init_directories(tmp_path, states, outputs)
    application.config["STATES_DIR"] = states
    for bp in (wiz_mod.wiz_bp, products_bp, files_bp, reports_mod.reports_bp, ai_mod.ai_bp, pl.pipeline_bp):
        application.register_blueprint(bp)
    with application.app_context():
        import backend.models  # noqa: F401
        db.create_all()
        yield application
        db.session.remove()
        db.drop_all()


@pytest.fixture
def client(app):
    return app.test_client()


@pytest.fixture(autouse=True)
def _no_real_services(monkeypatch):
    """Nothing in this file may reach Wiz or Gemini, whatever the repo .env holds."""
    for name in ("WIZI_CLIENT_ID", "WIZI_CLIENT_SECRET", "GEMINI_API_KEY"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setattr(ai_mod, "GEMINI_API_KEY", "")


def _p1():
    db.session.add(Product(id="p1", name="P1", owner="o", owner_email="o@example.com", env="prod", subscription_ids=["S"]))
    db.session.commit()


# ── N3: no worker recycling ──────────────────────────────────────────────────────────────────────────────────────────

def test_gunicorn_does_not_recycle_workers():
    src = (ROOT / "gunicorn.conf.py").read_text(encoding="utf-8")
    active = [ln for ln in src.splitlines() if not ln.lstrip().startswith("#")]
    assert not any("max_requests" in ln for ln in active)
    assert any(ln.startswith("limit_request_line") for ln in active)  # the size limits stay


# ── N6: draft overwrite keeps the server-owned "_" keys ──────────────────────────────────────────────────────────────

def test_draft_overwrite_keeps_server_owned_keys_and_still_drops_client_ones(client):
    _p1()
    rv = client.post("/api/products/p1/versions", json={"type": "minor", "notes": "n", "snapshot": {"meta": {}, "findings": []}})
    assert rv.status_code == 201
    snap = ReportSnapshot.query.filter_by(product_id="p1").one()
    snap.snapshot_data = {**snap.snapshot_data, "_scan_status": "done", "_scan_total": 7}
    db.session.commit()
    rv = client.post("/api/products/p1/versions", json={"type": "draft", "notes": "n2", "snapshot": {
        "meta": {"client": "c"}, "findings": [], "_scan_status": "fetching", "_evil": 1, "keep": 1}})
    assert rv.status_code in (200, 201), rv.get_data(as_text=True)
    db.session.expire_all()
    data = ReportSnapshot.query.filter_by(product_id="p1").one().snapshot_data
    assert data["_scan_status"] == "done" and data["_scan_total"] == 7  # server values survive, the client's are ignored
    assert "_evil" not in data and data["keep"] == 1 and data["meta"] == {"client": "c"}


# ── N7: states dir total-size cap ────────────────────────────────────────────────────────────────────────────────────

def test_upload_state_total_size_cap(client, app, monkeypatch):
    monkeypatch.setenv("STATES_MAX_TOTAL_MB", "1")
    d = app.config["STATES_DIR"]
    (d / "state_aaaaaaaaaaaa.json").write_bytes(b"x" * (1024 * 1024 - 10))
    rv = client.post("/api/upload-state", json={"meta": {}, "pad": "y" * 100})
    assert rv.status_code == 507 and "size" in rv.get_json()["error"]
    assert len(list(d.glob("state_*.json"))) == 1 and list(d.glob(".tmp_*")) == []
    (d / "state_aaaaaaaaaaaa.json").write_bytes(b"x" * 100)
    assert client.post("/api/upload-state", json={"meta": {}}).status_code == 201


def test_states_cap_defaults_to_500_mb_and_ignores_bad_values(monkeypatch):
    monkeypatch.delenv("STATES_MAX_TOTAL_MB", raising=False)
    assert retention.max_total_bytes("STATES_MAX_TOTAL_MB", files_mod.STATES_DEFAULT_MAX_TOTAL_MB) == 500 * 1024 * 1024
    for bad in ("abc", "0", "-5", ""):
        monkeypatch.setenv("STATES_MAX_TOTAL_MB", bad)
        assert retention.max_total_bytes("STATES_MAX_TOTAL_MB", 500) == 500 * 1024 * 1024


# ── N7 + N8: PDF retention: total bytes, CLEANUP_DAYS ────────────────────────────────────────────────────────────────

def _pdf(path: Path, size: int, age_s: float, now: float) -> Path:
    path.write_bytes(b"x" * size)
    os.utime(path, (now - age_s, now - age_s))
    return path


def test_output_total_bytes_cap_deletes_oldest_first_and_never_the_new_file(tmp_path, monkeypatch):
    monkeypatch.setenv("OUTPUT_MAX_TOTAL_MB", "1")
    now = time.time()
    half = 400 * 1024
    old = _pdf(tmp_path / "old.pdf", half, 300, now)
    mid = _pdf(tmp_path / "mid.pdf", half, 200, now)
    new = _pdf(tmp_path / "new.pdf", half, 100, now)
    assert reports_mod.enforce_output_retention(tmp_path, keep=new, now=now) == 1  # 1.2 MB -> drop the oldest
    assert not old.exists() and mid.exists() and new.exists()


def test_output_total_cap_keeps_a_single_file_bigger_than_the_cap(tmp_path, monkeypatch):
    monkeypatch.setenv("OUTPUT_MAX_TOTAL_MB", "1")
    now = time.time()
    big = _pdf(tmp_path / "big.pdf", 2 * 1024 * 1024, 0, now)
    older = _pdf(tmp_path / "older.pdf", 10, 50, now)
    reports_mod.enforce_output_retention(tmp_path, keep=big, now=now)
    assert big.exists() and not older.exists()


def test_output_total_cap_default_is_1_gb(monkeypatch):
    monkeypatch.delenv("OUTPUT_MAX_TOTAL_MB", raising=False)
    assert retention.max_total_bytes("OUTPUT_MAX_TOTAL_MB", reports_mod.OUTPUT_DEFAULT_MAX_TOTAL_MB) == 1024 * 1024 * 1024


def test_output_age_follows_cleanup_days(tmp_path, monkeypatch):
    now = time.time()
    day = 86400
    a = _pdf(tmp_path / "a.pdf", 1, 5 * day, now)
    b = _pdf(tmp_path / "b.pdf", 1, 1 * day, now)
    monkeypatch.setenv("CLEANUP_DAYS", "3")
    reports_mod.enforce_output_retention(tmp_path, now=now)
    assert not a.exists() and b.exists()


def test_cleanup_days_zero_disables_only_the_age_rule(tmp_path, monkeypatch):
    now = time.time()
    ancient = _pdf(tmp_path / "ancient.pdf", 1, 400 * 86400, now)
    monkeypatch.setenv("CLEANUP_DAYS", "0")
    reports_mod.enforce_output_retention(tmp_path, now=now)
    assert ancient.exists()
    monkeypatch.setattr(reports_mod, "OUTPUT_MAX_FILES", 1)  # the count cap still applies
    newer = _pdf(tmp_path / "newer.pdf", 1, 10, now)
    reports_mod.enforce_output_retention(tmp_path, now=now)
    assert newer.exists() and not ancient.exists()


def test_cleanup_days_is_one_shared_reader(monkeypatch):
    monkeypatch.delenv("CLEANUP_DAYS", raising=False)
    assert retention.cleanup_days() == 30
    for raw, want in (("45", 45), ("0", 0), ("-3", 0), ("abc", 30), ("", 30)):
        monkeypatch.setenv("CLEANUP_DAYS", raw)
        assert retention.cleanup_days() == want


# ── M9 residual: per-user AI rate limit ──────────────────────────────────────────────────────────────────────────────

def test_rate_limiter_is_a_sliding_window_that_does_not_count_refusals(monkeypatch):
    lim = rate_limit.RateLimiter(2, 100)
    clock = {"t": 1000.0}
    monkeypatch.setattr(time, "monotonic", lambda: clock["t"])
    assert lim.allow("u") and lim.allow("u")
    clock["t"] += 90
    assert not lim.allow("u") and not lim.allow("u")  # refused, not recorded
    assert lim.allow("other")
    clock["t"] += 15  # 105 s after the first two: they expired, the refusals did not extend anything
    assert lim.allow("u")


def test_rate_limiter_is_bounded_and_thread_safe():
    import threading

    lim = rate_limit.RateLimiter(1, 60, max_keys=50)
    for i in range(500):
        lim.allow(f"k{i}")
    assert len(lim._hits) <= 50
    lim2 = rate_limit.RateLimiter(100, 60)
    results = []
    threads = [threading.Thread(target=lambda: results.extend(lim2.allow("k") for _ in range(50))) for _ in range(8)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert results.count(True) == 100


def test_ai_routes_are_limited_per_user_with_the_documented_body(client, monkeypatch):
    class Svc:
        def improve_text(self, **kw):
            return "better"

    monkeypatch.setattr(ai_mod, "GEMINI_API_KEY", "k")
    monkeypatch.setattr(ai_mod, "get_gemini_service", lambda: Svc())
    monkeypatch.setattr(rate_limit.ai_requests, "max_events", 3)
    for _ in range(3):
        assert client.post("/api/suggest", json={"text": "hello"}).status_code != 429
    rv = client.post("/api/suggest", json={"text": "hello"})
    assert rv.status_code == 429
    assert rv.get_json() == {"error": "Too many AI requests, try again later", "code": "ai_rate_limited"}
    # the other AI endpoints share the same per-user bucket
    assert client.post("/api/generate-key-topics", json={}).status_code == 429


def test_ai_limit_is_per_user(client, monkeypatch):
    monkeypatch.setattr(rate_limit.ai_requests, "max_events", 1)
    with client.session_transaction() as s:
        s["user_email"] = "a@example.com"
    assert client.post("/api/suggest", json={"text": "x"}).status_code != 429
    assert client.post("/api/suggest", json={"text": "x"}).status_code == 429
    with client.session_transaction() as s:
        s["user_email"] = "b@example.com"
    assert client.post("/api/suggest", json={"text": "x"}).status_code != 429


def test_duplicate_detection_is_limited_to_5_per_user(client, monkeypatch):
    from backend.services.ai_service import GeminiService

    _p1()
    snap = ReportSnapshot(product_id="p1", version="1.0", environment="", version_type="major", status="draft",
                          saved_at=datetime.now(UTC), risk_score=0, snapshot_data={})
    db.session.add(snap)
    db.session.flush()
    for i in range(3):
        db.session.add(Finding(snapshot_id=snap.id, severity="low",
                               finding_data={"id": f"F-{i}", "title": f"t{i}", "description": "d", "category": "C"}))
    db.session.commit()
    svc = GeminiService(api_key="k")
    calls = []
    monkeypatch.setattr(svc, "_call_gemini", lambda **kw: (calls.append(1) or "[]", "m"))
    monkeypatch.setattr(ai_mod, "get_gemini_service", lambda: svc)
    url = "/api/products/p1/findings/detect-duplicates"
    for _ in range(5):
        assert client.get(url).status_code == 200
    n = len(calls)
    rv = client.get(url)
    assert rv.status_code == 429 and rv.get_json()["code"] == "ai_rate_limited"
    assert len(calls) == n  # no further Gemini work


def test_unconfigured_ai_does_not_consume_the_duplicate_budget(client, monkeypatch):
    _p1()
    snap = ReportSnapshot(product_id="p1", version="1.0", environment="", version_type="major", status="draft",
                          saved_at=datetime.now(UTC), risk_score=0, snapshot_data={})
    db.session.add(snap)
    db.session.flush()
    for i in range(3):
        db.session.add(Finding(snapshot_id=snap.id, severity="low", finding_data={"id": f"F-{i}", "title": "t", "category": "C"}))
    db.session.commit()

    def no_key():
        raise RuntimeError("Gemini API key not configured")

    monkeypatch.setattr(ai_mod, "get_gemini_service", no_key)
    for _ in range(8):
        assert client.get("/api/products/p1/findings/detect-duplicates").status_code == 501


# ── L1 residual: no force=True ───────────────────────────────────────────────────────────────────────────────────────

def test_no_get_json_force_true_left_in_the_backend():
    for f in (ROOT / "backend").rglob("*.py"):
        assert "force=True" not in f.read_text(encoding="utf-8").replace("os.replace", ""), f.name


def test_json_routes_still_work_with_a_json_content_type_and_refuse_other_bodies(client, monkeypatch):
    monkeypatch.setattr(reports_mod.pdf_service, "render_pdf", lambda html, meta: b"%PDF")
    assert client.post("/api/render-pdf", json={"html": "<p>x</p>", "meta": {}}).status_code == 200
    # a body that is not declared as JSON is no longer parsed (400, not a crash)
    rv = client.post("/api/render-pdf", data=json.dumps({"html": "<p>x</p>"}), content_type="text/plain")
    assert rv.status_code == 400
    monkeypatch.setenv("WIZI_CLIENT_ID", "x")
    monkeypatch.setenv("WIZI_CLIENT_SECRET", "y")
    rv = client.post("/api/wizi/ignore-issue", data="{}", content_type="text/plain")
    assert rv.status_code == 400
    rv = client.post("/api/wizi/ignore-issue", data="not json", content_type="application/json")
    assert rv.status_code == 400


# ── L2 residual: strong SECRET_KEY also under gunicorn ───────────────────────────────────────────────────────────────

def test_production_mode_reason_detects_gunicorn(monkeypatch):
    for name in ("DATABASE_URL", "K_SERVICE", "SERVER_SOFTWARE"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setattr(sys, "argv", ["pytest"])
    assert production_mode_reason() is None
    monkeypatch.setattr(sys, "argv", ["/usr/local/bin/gunicorn", "app:app"])
    assert "gunicorn" in production_mode_reason()


def test_app_refuses_to_start_under_gunicorn_with_a_weak_secret_key():
    """Fresh interpreter posing as gunicorn: SECRET_KEY='short' (set but weak, so load_dotenv cannot replace it) must stop
    the import before anything else runs. No Wiz/Gemini variables are passed on."""
    env = {k: v for k, v in os.environ.items() if not k.startswith(("WIZI_", "GEMINI_")) and k != "DATABASE_URL"}
    env.update(SECRET_KEY="short", WIZI_CLIENT_ID="", WIZI_CLIENT_SECRET="", GEMINI_API_KEY="", PYTHONPATH=str(ROOT))
    code = "import sys; sys.argv = ['gunicorn']; import app"
    proc = subprocess.run([sys.executable, "-c", code], cwd=str(ROOT), env=env, capture_output=True, text=True, timeout=120)
    assert proc.returncode != 0
    assert "SECRET_KEY is too short" in proc.stderr


# ── N11: control / line-separator characters in a Wiz query ──────────────────────────────────────────────────────────

@pytest.mark.parametrize("bad", ["\u2028", "\u2029", "\u0085", "\x0b", "\x0c", "\x00", "\x01", "\x08", "\x0e", "\x1b", "\x1f"])
def test_graphql_check_rejects_control_and_line_separator_characters(bad):
    for q in (f"query {{ a {bad} }}", f"query {{ a }} # c{bad}d\n", f'query {{ a(b: "x{bad}y") }}', f"{bad}query {{ a }}"):
        assert check_readonly_graphql(q) == "invalid character in query"


def test_graphql_check_allows_tab_newline_carriage_return():
    assert check_readonly_graphql("query {\r\n\ta\n\tb # note\r\n}") is None
    assert check_readonly_graphql("query { a }\r") is None
