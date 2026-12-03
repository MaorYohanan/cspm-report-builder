"""WRITES section of scripts/record-api-fixtures.py (Phase 5: report workspace fixtures).

Everything here may write, and it writes ONLY into the recorder's TEMP COPY of the database (and the temp Library directory):
* `assert_copy_only()` runs before EVERY request that is not a GET and checks that the app is bound to the copy, that the copy lives inside
  the recorder's own temp work directory, and that the real instance/ directory is not involved;
* the copy and the temp directories are deleted when the recorder exits (the `finally` in main());
* the Gemini service is replaced by a canned stub INSIDE THIS PROCESS only (no network, no key, no real model); the cases the real service
  would produce without a key (501) are recorded with no stub installed;
* what was written, seeded and patched is listed in `_meta.json` -> `writesInCopy`.

Fixture entries get extra optional keys next to `url` / `status` / `body`: `method` (always set for a write), `request` (the JSON body that was
sent), `headers` (only where a header matters: the download attachment name, the 429).
"""
from __future__ import annotations

import json
import tempfile
from datetime import datetime, timezone
from pathlib import Path

import fixture_synth as synth

STATE_ID = "0a1b2c3d4e5f"  # fixed 12-hex id of the synthetic state file (the real route would generate a random one)
WRITE_PRODUCTS = {
    "snaps": "fixture-w-snaps",            # published versions through the real routes: legacy-old, import, exceptions, evidence, formdraft
    "pipe": "fixture-w-pipe",              # a DRAFT as a finished pipeline scan leaves it
    "versions": "fixture-w-versions",      # the version write sequence (400 / 201 / 409 / publish 200 / 409)
    "memory": "fixture-w-memory",          # memory writes
    "memfull": "fixture-w-memfull",        # 2000 memory rows: the REAL cap, no patching
    "dupes_ok": "fixture-w-dupes-ok",      # a draft with duplicates (stubbed AI)
    "dupes_few": "fixture-w-dupes-few",    # one finding
    "dupes_many": "fixture-w-dupes-many",  # 151 findings in one category
}


def assert_copy_only(flask_app, copy: Path, work: Path, real_db: Path) -> None:
    uri = flask_app.config["SQLALCHEMY_DATABASE_URI"]
    assert copy.as_posix() in uri, f"app is not bound to the temp copy: {uri}"
    assert real_db.as_posix() not in uri, "app is bound to the REAL database"
    assert Path(copy).resolve().is_relative_to(Path(work).resolve()), "the copy is not inside the recorder's own temp directory"
    assert (real_db.parent.resolve() / "app.db") != Path(copy).resolve(), "the copy IS the real database"


def record_writes(flask_app, *, copy: Path, work: Path, real_db: Path, states_dir: Path, files: dict, meta: dict, auth: dict) -> list[str]:
    """Seed + record the write fixtures into `files` (name -> {url, method?, request?, status, body}). Returns the fixture names added."""
    import app as app_module
    import backend.routes.ai as ai_module
    from backend.database import db
    from backend.models import Finding, Product, ProductMemoryEntry, ReportSnapshot

    client = flask_app.test_client()
    added: list[str] = []
    seeded: list[str] = []
    patched: list[str] = []

    def call(method: str, url: str, body=None):
        if method != "GET":
            assert_copy_only(flask_app, copy, work, real_db)
        kwargs = {"headers": auth}
        if body is not None:
            kwargs["json"] = body
        res = getattr(client, method.lower())(url, **kwargs)
        try:
            parsed = res.get_json()
        except Exception:  # noqa: BLE001 - not JSON
            parsed = None
        if parsed is None:
            parsed = res.get_data(as_text=True)[:200]
        return res, parsed

    def record(name: str, method: str, url: str, body=None, headers: list[str] | None = None) -> tuple[int, object]:
        res, parsed = call(method, url, body)
        entry = {"url": url, "method": method, "status": res.status_code}
        if body is not None:
            entry["request"] = body
        if headers:
            entry["headers"] = {h: res.headers.get(h) for h in headers if res.headers.get(h)}
        entry["body"] = parsed
        files[name] = entry
        added.append(name)
        print(f"  {res.status_code}  {method} {url}  -> {name}")
        return res.status_code, parsed

    def seed_ok(method: str, url: str, body, expect: int) -> dict:
        res, parsed = call(method, url, body)
        assert res.status_code == expect, f"seeding {method} {url}: expected {expect}, got {res.status_code} {parsed}"
        return parsed

    def new_product(pid: str, subs: list[str]) -> None:
        assert_copy_only(flask_app, copy, work, real_db)
        db.session.add(Product(id=pid, name=f"{pid} (synthetic)", owner="o", owner_email="o@example.com", env="prod", subscription_ids=subs,
                               scan_frequency="quarterly", created_at=datetime.now(timezone.utc)))
        db.session.commit()
        seeded.append(f"product:{pid}")

    def post_version(pid: str, vtype: str, snap: dict, notes: str = "Example note") -> dict:
        return seed_ok("POST", f"/api/products/{pid}/versions", {"type": vtype, "notes": notes, "snapshot": snap}, 201)

    def publish(pid: str, ver: str) -> None:
        seed_ok("POST", f"/api/products/{pid}/versions/{ver}/publish", None, 200)

    assert_copy_only(flask_app, copy, work, real_db)
    P = WRITE_PRODUCTS
    for pid in P.values():
        new_product(pid, [synth.SUB_A, synth.SUB_B])
    meta_products = list(P.values())

    # ---- 1. version snapshots: seeded with the app's own routes / models, recorded with GET /api/products/<id>/versions/<ver> -------------
    sequence = [("legacy-old", synth.snap_legacy_old), ("import-published", synth.snap_import_published), ("exceptions", synth.snap_exceptions),
                ("evidence", synth.snap_evidence), ("formdraft", synth.snap_formdraft)]
    versions: dict[str, str] = {}
    for i, (label, build) in enumerate(sequence):
        summary = post_version(P["snaps"], "major" if i == 0 else "minor", build(), notes=f"Example note {label}")
        publish(P["snaps"], summary["version"])
        versions[label] = summary["version"]
        seeded.append(f"version:{label} -> published via POST /versions + /publish")
    for label, _ in sequence:
        record(f"snapshot.{label}", "GET", f"/api/products/{P['snaps']}/versions/{versions[label]}")

    # a finished pipeline scan: the draft is written by the scan worker (models), not by a route
    data, rows = synth.pipeline_draft()
    snap = ReportSnapshot(product_id=P["pipe"], version="1.0", version_type="major", version_notes="", status="draft", saved_at=datetime.now(timezone.utc),
                          risk_score=0, report_version="1.0", snapshot_data=data)
    db.session.add(snap)
    db.session.flush()
    for r in rows:
        exc = r.get("exception") or {}
        db.session.add(Finding(snapshot_id=snap.id, severity=r["severity"], exception_active=bool(exc.get("active")),
                               exception_kind="acknowledge" if exc.get("kind") == "acknowledge" else None, finding_data=r))
    db.session.commit()
    seeded.append("version:pipeline-draft -> models (as the scan worker writes it)")
    record("snapshot.pipeline-draft", "GET", f"/api/products/{P['pipe']}/versions/1.0")

    # ---- 2. version writes ---------------------------------------------------------------------------------------------------------------
    pid = P["versions"]
    small = synth.snapshot(synth.meta(), synth.snap_import_published()["findings"][:1])  # what the new UI posts: no formDraft
    record("versions.post.400-no-draft", "POST", f"/api/products/{pid}/versions", {"type": "draft", "notes": "Example note", "snapshot": small})
    record("versions.post.400-missing-field", "POST", f"/api/products/{pid}/versions", {"type": "major", "snapshot": small})
    record("versions.post.201", "POST", f"/api/products/{pid}/versions", {"type": "major", "notes": "Example note", "snapshot": small})
    record("versions.post.201-draft-update", "POST", f"/api/products/{pid}/versions", {"type": "draft", "notes": "Example note updated", "snapshot": small})
    record("versions.post.409-draft-exists", "POST", f"/api/products/{pid}/versions", {"type": "minor", "notes": "Example note", "snapshot": small})
    record("versions.publish.200", "POST", f"/api/products/{pid}/versions/1.0/publish")
    record("versions.publish.409", "POST", f"/api/products/{pid}/versions/1.0/publish")
    record("versions.post.201-after-publish", "POST", f"/api/products/{pid}/versions", {"type": "minor", "notes": "Example note", "snapshot": small})

    # ---- 3. product memory ---------------------------------------------------------------------------------------------------------------
    pid = P["memory"]
    entry_url = f"/api/products/{pid}/memory/entry"
    cfg, host, inv = "configurationfindings", "hostconfigurationruleassessments", "inventoryfindings"
    seed_entries = [
        (synth.SUB_A, "Storage account allows public blob access", "Accepted risk: public website assets only.", "excepted", f"{cfg}|{synth.RULE_1}"),
        (synth.SUB_A, "Virtual machine misses the endpoint agent", "", "deleted", None),
        (synth.SUB_B, "Key vault has soft delete disabled", "Fix planned next sprint.", "temp_excepted", f"{host}|{synth.RULE_3}"),
        (synth.SUB_B, "Function app uses an old runtime", "Acknowledged by the owner.", "acknowledged", f"{inv}|{synth.RULE_4}"),
        (synth.SUB_C, "חשבון אחסון חשוף לציבור", "", "excepted", None),
    ]
    for sub, title, reason, source, rk in seed_entries:
        body = {"subscription": sub, "title": title, "reason": reason, "source": source}
        if rk:
            body["rule_key"] = rk
        seed_ok("POST", entry_url, body, 200)
    record("memory.all-sources", "GET", f"/api/products/{pid}/memory")
    fresh = {"subscription": synth.SUB_C, "title": "Database allows public network access", "reason": "Accepted risk: internal test network.", "source": "excepted",
             "rule_key": f"{cfg}|{synth.RULE_2}"}
    record("memory.post.ok", "POST", entry_url, fresh)
    record("memory.post.400-bad-source", "POST", entry_url, {**fresh, "source": "ignored"})
    record("memory.post.400-no-title", "POST", entry_url, {**fresh, "title": "  "})
    record("memory.delete.ok", "DELETE", entry_url, {"subscription": synth.SUB_C, "title": "Database allows public network access", "rule_key": f"{cfg}|{synth.RULE_2}"})
    record("memory.delete.consumed-temp", "DELETE", entry_url + "?reason=consumed", {"subscription": synth.SUB_B, "title": "Key vault has soft delete disabled"})
    record("memory.delete.400-bad-marker", "DELETE", entry_url + "?reason=whatever", {"subscription": synth.SUB_B, "title": "Key vault has soft delete disabled"})

    # the REAL cap (products._MAX_MEMORY_ENTRIES = 2000): fill the copy's table, no monkeypatching
    from backend.routes import products as products_module

    cap = products_module._MAX_MEMORY_ENTRIES
    assert_copy_only(flask_app, copy, work, real_db)
    db.session.bulk_insert_mappings(ProductMemoryEntry, [
        {"product_id": P["memfull"], "subscription": f"filler-{i // 50}", "title": f"filler entry {i}", "reason": "", "source": "excepted", "rule_key": None} for i in range(cap)
    ])
    db.session.commit()
    seeded.append(f"memory:{cap} filler rows in the full-memory product (the route's real cap)")
    record("memory.post.limit-429", "POST", f"/api/products/{P['memfull']}/memory/entry",
           {"subscription": synth.SUB_A, "title": "Storage account allows public blob access", "reason": "", "source": "excepted"})

    # ---- 4. duplicate detection ---------------------------------------------------------------------------------------------------------
    few = synth.snapshot(synth.meta(), synth.many_findings(1))
    ok = synth.snapshot(synth.meta(), [synth.finding(f"CSPM-{i:03d}", t, "high", "CSPM", synth.SUB_A) for i, t in enumerate(
        ["Storage account allows public blob access", "Storage account permits anonymous blob read", "Key vault has soft delete disabled",
         "Key vault purge protection is disabled", "Virtual machine misses the endpoint agent", "Network security group allows any inbound"], 1)])
    many = synth.snapshot(synth.meta(), synth.many_findings(151))
    post_version(P["dupes_few"], "major", few)
    publish(P["dupes_few"], "1.0")
    post_version(P["dupes_ok"], "major", ok)  # stays a DRAFT: the route prefers the newest draft
    post_version(P["dupes_many"], "major", many)
    publish(P["dupes_many"], "1.0")
    seeded.append("versions for the duplicate products: 1 finding (published), 6 findings (draft), 151 findings in one category (published)")

    dupes = lambda p, q="": f"/api/products/{p}/findings/detect-duplicates{q}"  # noqa: E731
    record("dupes.no-snapshot", "GET", dupes("fixture-empty"))
    record("dupes.too-few", "GET", dupes(P["dupes_few"]))
    record("dupes.requires-confirmation", "GET", dupes(P["dupes_many"]))
    record("dupes.501-no-key", "GET", dupes(P["dupes_ok"]))  # no key, no stub: get_gemini_service() raises -> 501

    # ---- 5. AI routes: 501 without a key, then a canned stub (in this process only) ----------------------------------------------------
    flask_text = "Example text"
    ai_501 = {
        "ai.suggest.501": ("/api/suggest", {"text": flask_text, "field": "description"}),
        "ai.summarize.501": ("/api/summarize-remediation", {"title": "Example finding", "text": flask_text}),
        "ai.exec-summary.501": ("/api/generate-exec-summary", {"findings": [{"title": "Example finding", "severity": "high", "category": "CSPM"}], "client": "Example Client"}),
        "ai.key-topics.501": ("/api/generate-key-topics", {"findings": [{"title": "Example finding", "severity": "high"}], "client": "Example Client"}),
    }
    assert not ai_module.GEMINI_API_KEY and ai_module._gemini_service is None, "the recorder must start with no AI configured"
    for name, (url, body) in ai_501.items():
        record(name, "POST", url, body)

    class StubGemini:
        """Canned answers, shaped like backend/services/ai_service.py GeminiService (same methods, same return types)."""

        fail = False

        def _maybe_fail(self):
            if self.fail:
                raise RuntimeError("API error 503: example upstream failure")

        def improve_text(self, text, field_context=None, model=None, **_kw):
            self._maybe_fail()
            return "טקסט לדוגמה", model

        def summarize_remediation(self, title="", description="", remediation="", model=None, **_kw):
            self._maybe_fail()
            return "- טקסט לדוגמה\n- טקסט לדוגמה", model

        def generate_exec_summary(self, findings, client="", model=None, **_kw):
            self._maybe_fail()
            return "טקסט לדוגמה\n\nטקסט לדוגמה", model

        def generate_key_topics(self, findings, client="", model=None, **_kw):
            self._maybe_fail()
            return "טקסט לדוגמה\nטקסט לדוגמה\nטקסט לדוגמה", model

        def detect_duplicate_findings(self, findings, limit_per_category=None, **_kw):
            self._maybe_fail()
            ids = [f["id"] for f in findings if isinstance(f, dict) and f.get("id")]
            pairs = [{"findingId1": ids[0], "findingId2": ids[1], "similarity": 0.93}, {"findingId1": ids[2], "findingId2": ids[3], "similarity": 0.88},
                     {"findingId1": ids[0], "findingId2": "CSPM-999", "similarity": 0.9}]  # the last one points at a finding that does not exist: dropped by the route
            warnings = [f"Analysis limited to first {limit_per_category} findings in CSPM (151 total)"] if limit_per_category else []
            return pairs, warnings

    stub = StubGemini()
    orig_key, orig_service = ai_module.GEMINI_API_KEY, ai_module._gemini_service
    ai_module.GEMINI_API_KEY, ai_module._gemini_service = "fixture-not-a-real-key", stub
    patched.append("backend.routes.ai.GEMINI_API_KEY / _gemini_service -> canned StubGemini (no network, no real model); restored afterwards")
    try:
        one = [{"title": "Example finding", "severity": "high", "category": "CSPM", "exception": {"active": False}}]
        record("ai.suggest.ok", "POST", "/api/suggest", {"text": flask_text, "field": "description", "model": "gemini-2.5-flash"})
        record("ai.suggest.400", "POST", "/api/suggest", {"text": "  ", "field": "description"})
        record("ai.summarize.ok", "POST", "/api/summarize-remediation", {"title": "Example finding", "description": flask_text, "text": flask_text})
        record("ai.summarize.400", "POST", "/api/summarize-remediation", {"title": "", "text": ""})
        record("ai.exec-summary.ok", "POST", "/api/generate-exec-summary", {"findings": one, "client": "Example Client", "model": "gemini-2.5-pro"})
        record("ai.exec-summary.400", "POST", "/api/generate-exec-summary", {"findings": [], "client": "Example Client"})
        record("ai.key-topics.ok", "POST", "/api/generate-key-topics", {"findings": [{"title": "Example finding", "severity": "high"}], "client": "Example Client"})
        record("ai.key-topics.400", "POST", "/api/generate-key-topics", {"findings": []})
        stub.fail = True
        record("ai.suggest.502", "POST", "/api/suggest", {"text": flask_text, "field": "description"})
        record("ai.key-topics.502", "POST", "/api/generate-key-topics", {"findings": [{"title": "Example finding", "severity": "high"}]})
        record("dupes.502-service-error", "GET", dupes(P["dupes_ok"]))
        stub.fail = False

        record("dupes.pairs", "GET", dupes(P["dupes_ok"]))
        record("dupes.pairs.confirmed", "GET", dupes(P["dupes_many"], "?confirmed=true"))
    finally:
        ai_module.GEMINI_API_KEY, ai_module._gemini_service = orig_key, orig_service

    # ---- 6. state file: a synthetic file in the TEMP Library directory, downloaded through the real route -------------------------------------
    assert states_dir.resolve().is_relative_to(Path(tempfile.gettempdir()).resolve()), "the Library is not a temp directory"
    (states_dir / f"state_{STATE_ID}.json").write_text(json.dumps(synth.autosave_full(), ensure_ascii=False, indent=2), encoding="utf-8")
    seeded.append("library:state file written to the temp states directory (fixed id)")
    record("state.file", "GET", f"/api/download-state/{STATE_ID}", headers=["Content-Type", "Content-Disposition"])
    record("state.not-found", "GET", "/api/download-state/ffffffffffff")

    # ---- 7. rate limit: the limiter reads RATE_LIMIT_MAX at import time, so the module value is lowered for three requests ---------------------
    old_max = app_module.RATE_LIMIT_MAX
    app_module.RATE_LIMIT_MAX = 2
    with app_module._rate_store_lock:
        app_module._rate_store.clear()
    patched.append("app.RATE_LIMIT_MAX 0 -> 2 for three POSTs (the limiter reads it at import time), then restored and the counters cleared")
    try:
        for _ in range(2):
            call("POST", entry_url, fresh)
        record("rate-limit.429", "POST", entry_url, fresh, headers=["Content-Type", "Retry-After"])
    finally:
        app_module.RATE_LIMIT_MAX = old_max
        with app_module._rate_store_lock:
            app_module._rate_store.clear()
    # the memory write above was throttled: remove nothing, the copy is thrown away

    meta["writesInCopy"] = {
        "note": "every fixture below with a `method` was produced by a write (or by a read that needed written data) against the TEMP COPY only; the copy and the temp Library are deleted at exit",
        "products": meta_products,
        "seeded": seeded,
        "patchedInProcess": patched,
        "fixtures": sorted(added),
    }
    return added
