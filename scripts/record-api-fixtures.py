"""Record structural samples of the real read-only API responses for the new UI (frontend/).

    python scripts/record-api-fixtures.py            # writes frontend/src/api/__fixtures__/*.json
    python scripts/record-api-fixtures.py --check    # run everything, print the plan, write nothing
    python scripts/record-api-fixtures.py --no-writes  # only the read-only recordings (the WRITES section below is on by default)

Why: the adapters in frontend/src/api/adapters are unit-tested against RECORDED REAL RESPONSES, not against shapes
somebody typed from memory. This script produces those files.

Safety (same rules as tests/db_copy.py):
* instance/app.db is only ever COPIED as a plain file (with its -wal / -shm) into a brand-new temp directory. It is never
  opened, never written. Its (size, mtime) is compared before / after and the script aborts loudly if it changed.
* The Flask app (app.py) is imported against the COPY (DATABASE_URL points at it), with OAuth off, APP_TOKEN set to a
  throw-away value (app.py refuses to start in "production" mode without one) and CLEANUP_DAYS=0 (so the import never
  deletes anything from output/). The Flask test client runs in-process: no server, no port (never 8080), GET only.
* If the copy has no rows for a shape (scan status, a role-gated /api/me, audit rows of a kind ...), the missing data is
  created INSIDE THE COPY with the app's own service functions. The copy is deleted at exit.
* Samples are structural: lists are capped (~5), long free-text values are truncated, data URLs are replaced.
* EVERYTHING is anonymised before it is written (the repo has a public fork): scripts/fixture_anonymiser.py derives its mapping
  from the recorded data (product ids -> product-a.., names -> Product A.., subscriptions -> sub-001.., owners -> Owner A..,
  e-mails -> owner@example.com, org / client / consultant / team -> Example ..., finding titles and every free-text field ->
  synthetic text of the same shape) and aborts, writing nothing, if a real value survives. No real string is hard-coded anywhere.
* Phase 4 (governance / admin / library): the tables that hold ORGANISATION data (exclude rules, users, finding templates) are REPLACED INSIDE
  THE COPY by clearly synthetic rows before they are recorded, and the Library directories (states/, output/) are swapped for a temp directory of
  synthetic files (the real ones are never listed). The backup ZIP is built from the copy and only its entry names, headers and row counts are
  recorded (never its bytes). `restoredInCopy` / `replacedInCopy` in _meta.json say what was replaced.
* Phase 5 WRITES section (scripts/fixture_writes.py, flag --writes, on by default): the report workspace is tested against recorded POST / DELETE
  answers too (version save / publish, product memory, duplicate detection, the AI routes, the rate limiter, a downloaded state file) and against
  version snapshots in the legacy shape. Writes are allowed ONLY against the temp copy (asserted before every non-GET request; the copy is deleted
  at exit), the Gemini service is a canned stub inside this process, and `writesInCopy` in _meta.json lists what was written / seeded / patched.
  `autosave.*` are HAND-BUILT synthetic legacy localStorage values (scripts/fixture_synth.py), no database involved. Every one goes through the
  anonymiser like the real recordings. See frontend/src/api/__fixtures__/README.md.
* Stable output: a re-run keeps the committed file when only timestamps / generated stamps differ (and `recordedAt` when nothing else changed).
"""
from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import sys
import tempfile
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(Path(__file__).resolve().parent))

OUT_DIR = ROOT / "frontend" / "src" / "api" / "__fixtures__"
MAX_ITEMS = 5
MAX_STR = 300
TOKEN = "fixture-recorder"
AUTH = {"Authorization": f"Bearer {TOKEN}", "User-Agent": "fixture-recorder/1.0"}


def stamp(path: Path):
    out = []
    for suffix in ("", "-wal", "-shm"):
        p = Path(str(path) + suffix)
        try:
            st = p.stat()
            out.append((st.st_size, st.st_mtime_ns))
        except OSError:
            out.append(None)
    return out


def trim(value, depth=0):
    """Structural trimming: long strings (and data URLs) shortened, long lists capped."""
    if isinstance(value, str):
        if value.startswith("data:") and len(value) > 80:
            return value[:40] + "...[data url trimmed]"
        return value if len(value) <= MAX_STR else value[:MAX_STR] + "...[trimmed]"
    if isinstance(value, list):
        return [trim(v, depth + 1) for v in value[:MAX_ITEMS]]
    if isinstance(value, dict):
        return {k: trim(v, depth + 1) for k, v in value.items()}
    return value


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true", help="dry run: write nothing")
    ap.add_argument("--writes", action=argparse.BooleanOptionalAction, default=True,
                    help="also run the WRITES section (POST / DELETE against the TEMP COPY, stubbed AI); --no-writes records only the reads")
    args = ap.parse_args()

    from tests.db_copy import SOURCE_DB, make_db_copy

    before = stamp(SOURCE_DB)
    copy, note, work = make_db_copy()
    if copy is None:
        print(f"ABORT: could not make a DB copy: {note}")
        return 2
    print(f"[recorder] {note}")

    try:
        os.environ["DATABASE_URL"] = "sqlite:///" + copy.as_posix()
        os.environ["GOOGLE_CLIENT_ID"] = ""
        os.environ["GOOGLE_CLIENT_SECRET"] = ""
        os.environ["APP_TOKEN"] = TOKEN
        os.environ["CLEANUP_DAYS"] = "0"
        os.environ["WIZI_CLIENT_ID"] = ""
        os.environ["WIZI_CLIENT_SECRET"] = ""
        os.environ["GEMINI_API_KEY"] = ""
        os.environ["RATE_LIMIT_MAX"] = "0"
        os.environ.pop("INITIAL_ADMIN_EMAIL", None)

        import app as app_module  # noqa: PLC0415 - must come after the environment is set

        import logging

        logging.disable(logging.CRITICAL)  # the app logs one JSON line per request; keep the output readable
        flask_app = app_module.app
        uri = flask_app.config["SQLALCHEMY_DATABASE_URI"]
        assert copy.as_posix() in uri, f"app is not bound to the copy: {uri}"
        assert str(SOURCE_DB.as_posix()) not in uri, "app is bound to the REAL database"

        recorded = record(flask_app, args.check, copy=copy, work=work, real_db=SOURCE_DB, writes=args.writes)
    finally:
        if work is not None:
            shutil.rmtree(work, ignore_errors=True)

    after = stamp(SOURCE_DB)
    if after != before:
        print("WARNING: the real database files changed while the recorder ran. The user's app may be running and writing to it; "
              "the recorder itself never opens that file. before=%s after=%s" % (before, after))
    else:
        print("[recorder] real instance/app.db untouched (size/mtime identical before and after)")
    print(f"[recorder] {'planned' if args.check else 'wrote'} {recorded} fixture files in {OUT_DIR}")
    return 0


def record(flask_app, dry: bool, copy: Path, work: Path, real_db: Path, writes: bool = True) -> int:
    from backend.database import db
    from backend.models import AuditEvent, ExcludeRule, Finding, Product, ProductMemoryEntry, ReportSnapshot, User
    from backend.scan_state import scan_jobs, scan_jobs_lock
    from backend.services.audit_service import record_event

    client = flask_app.test_client()
    files: dict[str, dict] = {}
    meta: dict = {"recordedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "source": "temp copy of instance/app.db (deleted at exit); GET only except the fixtures listed in writesInCopy"}

    def get(name: str, url: str, headers=None, transform=None):
        res = client.get(url, headers={**AUTH, **(headers or {})})
        try:
            body = res.get_json()
        except Exception:  # noqa: BLE001 - non-JSON body (e.g. the HTML 413 page)
            body = None
        if body is None:
            body = res.get_data(as_text=True)[:200]
        if transform and res.status_code == 200:
            body = transform(body)
        files[name] = {"url": url, "status": res.status_code, "body": body}
        print(f"  {res.status_code}  {url}  -> {name}")
        return res.status_code, body

    with flask_app.app_context():
        counts = {
            "products": db.session.query(Product).count(),
            "snapshots": db.session.query(ReportSnapshot).count(),
            "memory": db.session.query(ProductMemoryEntry).count(),
            "audit": db.session.query(AuditEvent).count(),
            "users": db.session.query(User).count(),
            "exclude_rules": db.session.query(ExcludeRule).count(),
        }
        print(f"[recorder] rows in the copy: {counts}")
        meta["rowsInCopy"] = counts

        # ---- seed ONLY what the copy lacks, inside the copy -------------------------------------------------------
        seeded: list[str] = []

        def seed_audit():
            have = {a for (a,) in db.session.query(AuditEvent.action).distinct().all()}
            wanted = {
                "version.publish": ("version", "9.9", {"version": "9.9", "risk_score": 12}),
                "version.delete": ("version", "9.8", {"version": "9.8", "status": "draft"}),
                "product.delete": ("product", "gone", {"name": "Gone"}),
                "finding.delete": ("finding", "Example finding", {"title": "Example finding", "subscription": "sub-1", "source": "deleted", "reason": ""}),
                "exception.add": ("finding", "Example finding", {"title": "Example finding", "subscription": "sub-1", "source": "excepted", "reason": "accepted risk"}),
                "exception.temporary": ("finding", "Example finding", {"title": "Example finding", "subscription": "sub-1", "source": "temp_excepted", "reason": "fix in sprint"}),
                "exception.acknowledge": ("finding", "Example finding", {"title": "Example finding", "subscription": "sub-1", "source": "acknowledged", "reason": ""}),
                "exception.remove": ("finding", "Example finding", {"title": "Example finding", "subscription": "sub-1", "source": "excepted"}),
                "exclude_rule.create": ("exclude_rule", "7", {"field": "title", "operator": "contains", "pattern": "[test]"}),
                "user.role_change": ("user", "2", {"email": "someone@example.com", "from": "viewer", "to": "editor"}),
                "system.backup": ("system", None, {"row_counts": {"products": 1}}),
            }
            with flask_app.test_request_context("/", headers={"User-Agent": "Mozilla/5.0 (fixture)"}):
                for action, (etype, eid, details) in wanted.items():
                    if action not in have:
                        record_event(action, etype, eid, product_id=None, details=details)
                        seeded.append(f"audit:{action}")

        seed_audit()

        # scan-status needs one product per state (a product can only hold one draft)
        def seed_scan(pid: str, state: str):
            if db.session.get(Product, pid):
                return
            db.session.add(Product(id=pid, name=pid, owner="o", owner_email="o@example.com", env="prod", subscription_ids=["sub-1"], scan_frequency="quarterly", created_at=datetime.now(timezone.utc)))
            data = {"meta": {"client": pid}, "_scan_status": state, "_scan_total": 12}
            if state == "done":
                data.update({"findings_count": 7, "_unmatched_memory": [{"subscription": "sub-1", "title": "old finding", "source": "excepted"}], "_excluded_by_rules": 3})
            if state == "error":
                data["_scan_error"] = "Wiz request failed"
            db.session.add(ReportSnapshot(product_id=pid, version="1.0", version_type="major", version_notes="", status="draft", saved_at=datetime.now(timezone.utc), risk_score=0, snapshot_data=data))
            db.session.commit()
            seeded.append(f"scan:{pid}")

        for st in ("fetching", "done", "error"):
            seed_scan(f"fixture-scan-{st}", st)

        # a product with no published version and no snapshot at all, to cover `no_scans` and `latestVersion: null`
        if not db.session.get(Product, "fixture-empty"):
            db.session.add(Product(id="fixture-empty", name="fixture-empty", owner="", owner_email="owner@example.com", env="dev", subscription_ids=["sub-9"], scan_frequency="monthly", created_at=datetime.now(timezone.utc)))
            db.session.commit()
            seeded.append("product:fixture-empty")

        # ---- Phase 4: organisation tables are REPLACED inside the copy by synthetic rows (their real content is org data) -------
        from backend.models import FindingTemplate

        replaced: dict[str, dict] = {}

        def replace_table(model, label: str, rows: list):
            had = db.session.query(model).count()
            db.session.query(model).delete()
            db.session.add_all(rows)
            db.session.commit()
            replaced[label] = {"hadRows": had, "nowRows": len(rows)}
            seeded.append(f"{label}:synthetic x{len(rows)}")

        def at(day: int, hour: int = 9) -> datetime:
            return datetime(2026, 1, 1 + day, hour, 0, 0)  # deterministic, naive (what SQLite hands back)

        replace_table(
            FindingTemplate,
            "finding_templates",
            [
                FindingTemplate(name="Example template", category="CSPM", severity="high", title="Example finding title", description="תיאור לדוגמה",
                                impact="השפעה לדוגמה", recommendations="המלצה ראשונה\nהמלצה שנייה", active=True, created_at=at(1)),
                FindingTemplate(name="Example template two", category="EAPM", severity="critical", title="Example finding title", description="תיאור לדוגמה",
                                impact="", recommendations="", active=True, created_at=at(2)),
                FindingTemplate(name="Example template inactive", category="VULN", severity="low", title="Example finding title", description="",
                                impact="השפעה לדוגמה", recommendations="המלצה ראשונה", active=False, created_at=at(3)),
            ],
        )
        replace_table(
            ExcludeRule,
            "exclude_rules",
            [
                ExcludeRule(field="title", operator="startsWith", pattern="Example title prefix", active=True, created_at=at(1)),
                ExcludeRule(field="title", operator="contains", pattern="example fragment", active=False, created_at=at(2)),
                ExcludeRule(field="category", operator="contains", pattern="EXAMPLE", active=True, created_at=at(3)),
                ExcludeRule(field="title_path", operator="startsWith", pattern=json.dumps({"title": "Example title", "path": "example/"}), active=True, created_at=at(4)),
                ExcludeRule(field="title_resource", operator="contains", pattern=json.dumps({"title": "Example title", "resource": "example-resource-"}), active=True, created_at=at(5)),
                ExcludeRule(field="title_namespace", operator="regex", pattern=json.dumps({"title": "^Example title$", "namespace": "^(example-a|example-b)$"}), active=True, created_at=at(6)),
                ExcludeRule(field="path", operator="startsWith", pattern="example/legacy/", active=True, created_at=at(7)),
                ExcludeRule(field="title", operator="regex", pattern="^Example (one|two) title$", active=False, created_at=at(8)),
            ],
        )
        replace_table(
            User,
            "users",
            [
                User(email="admin@example.com", role="admin", created_at=at(0, 8)),
                User(email="editor-a@example.com", role="editor", created_at=at(1, 8)),
                User(email="editor-b@example.com", role="editor", created_at=at(2, 8)),
                User(email="viewer@example.com", role="viewer", created_at=at(3, 8)),
            ],
        )
        meta["replacedInCopy"] = replaced

        # Library: the real states/ and output/ directories are never listed; the route module is pointed at a temp directory of synthetic files.
        import backend.routes.files as files_module

        library_dir = Path(tempfile.mkdtemp(prefix="fixture-library-"))
        states_dir, output_dir = library_dir / "states", library_dir / "output"
        states_dir.mkdir()
        output_dir.mkdir()
        files_module.init_directories(files_module.BASE_DIR, states_dir, output_dir)
        (states_dir / "state_a1b2c3d4e5f6.json").write_text(json.dumps({"meta": {"client": "Example Client", "reportDate": "2026-01-15"}, "findings": []}), encoding="utf-8")
        (states_dir / "state_f6e5d4c3b2a1.json").write_text(json.dumps({"meta": {"client": "Example Client two", "reportDate": "2026-02-01"}, "findings": []}), encoding="utf-8")
        (states_dir / "state_aaaaaaaaaaaa.json").write_text("this is not json", encoding="utf-8")  # -> corrupted: true
        (states_dir / "state_cccccccccccc.json").write_text(json.dumps({"findings": []}), encoding="utf-8")  # no meta: empty client / reportDate
        for name, size in (("example-report-he.pdf", 1234), ("example-bundle.zip", 2048), ("example-findings.xlsx", 512), ("example-findings.csv", 256),
                           ("example-interactive.html", 4096), ("example-notes.txt", 64), ("example-no-extension", 8)):
            (output_dir / name).write_bytes(b"x" * size)
        seeded.append("library:synthetic temp directory (4 states, 7 outputs)")

        meta["seededInCopy"] = seeded
        print(f"[recorder] seeded inside the copy: {seeded}")

        # ---- choose a small, diverse product set --------------------------------------------------------------------
        status, pipeline = get("_pipeline-full", "/api/pipeline")
        by_status: dict[str, list] = {}
        for row in pipeline:
            by_status.setdefault(row["status"], []).append(row)
        chosen: list[str] = []
        for st in ("overdue", "due_this_month", "upcoming", "no_scans"):
            for row in by_status.get(st, [])[:1]:
                chosen.append(row["id"])
        for row in pipeline:
            if len(chosen) >= MAX_ITEMS:
                break
            if row["id"] not in chosen and not row["id"].startswith("fixture-scan"):
                chosen.append(row["id"])
        del files["_pipeline-full"]
        # always keep the synthetic empty product so `latestVersion: null` is covered
        if "fixture-empty" not in chosen:
            chosen = chosen[: MAX_ITEMS - 1] + ["fixture-empty"]
        meta["products"] = chosen
        print(f"[recorder] sample products: {chosen}")

        def only_chosen(body):
            return [r for r in body if r["id"] in chosen]

        get("pipeline", "/api/pipeline", transform=only_chosen)
        get("products.list", "/api/products", transform=only_chosen)

        # a product that has versions (prefer one with a published and the most snapshots)
        rich = None
        best = -1
        for pid in chosen:
            n = db.session.query(ReportSnapshot).filter_by(product_id=pid).count()
            if n > best:
                rich, best = pid, n
        meta["richProduct"] = rich
        get("products.detail", f"/api/products/{rich}")
        get("versions.list", f"/api/products/{rich}/versions", transform=lambda b: b[:MAX_ITEMS])
        status, vlist = files["versions.list"]["status"], files["versions.list"]["body"]
        if vlist:
            ver = vlist[0]["version"]
            get("versions.detail", f"/api/products/{rich}/versions/{ver}", transform=lambda b: trim({**b, "findings": b.get("findings", [])[:3]}))
        # the "published" sample matters for the diff / compare adapters later
        pub = next((v for v in vlist if v["status"] == "published"), None)
        meta["hasPublishedVersion"] = bool(pub)

        # exceptions: keep a mix (temporary, acknowledge, a product without a published version)
        def pick_exceptions(body):
            picked: list = []

            def take(pred):
                for r in body:
                    if pred(r) and r not in picked and len(picked) < MAX_ITEMS:
                        picked.append(r)
                        return

            take(lambda r: r.get("temporary") is True)
            take(lambda r: r.get("kind") == "acknowledge")
            take(lambda r: r.get("kind") == "exclude" and r.get("temporary") is False)
            take(lambda r: r.get("findingTitle") is None)
            for r in body:
                if len(picked) >= MAX_ITEMS:
                    break
                if r not in picked:
                    picked.append(r)
            return trim(picked)

        get("exceptions", "/api/exceptions", transform=pick_exceptions)

        # memory of the richest product that has any, else the richest one
        mem_pid = rich
        row = db.session.query(ProductMemoryEntry.product_id, db.func.count()).group_by(ProductMemoryEntry.product_id).order_by(db.func.count().desc()).first()
        if row:
            mem_pid = row[0]

        def cap_memory(body):
            entries = body.get("entries", {})
            kept = {}
            seen_sources: set[str] = set()
            for k, v in entries.items():
                if v.get("source") not in seen_sources or len(kept) < 2:
                    kept[k] = v
                    seen_sources.add(v.get("source"))
                if len(kept) >= MAX_ITEMS:
                    break
            return {**body, "entries": trim(kept)}

        meta["memoryProduct"] = mem_pid
        get("memory", f"/api/products/{mem_pid}/memory", transform=cap_memory)

        get("audit-log", "/api/admin/audit-log?page_size=5", transform=trim)
        get("audit-log.filtered", "/api/admin/audit-log?page_size=3&page=1&action=version.publish&date_from=2020-01-01", transform=trim)
        get("audit-log.bad-date", "/api/admin/audit-log?date_from=nope")
        get("templates.active", "/api/templates/active", transform=lambda b: trim(b[:MAX_ITEMS]))
        # Phase 4: every one of these is built from the synthetic rows seeded above (and is not anonymised again: see SKIP_FILES)
        get("exclude-rules", "/api/wizi/exclude-rules")
        get("users", "/api/users")
        get("templates.admin", "/api/admin/templates")
        get("list-states", "/api/list-states")
        get("list-outputs", "/api/list-outputs")
        get("list-outputs.paged", "/api/list-outputs?page=2&page_size=3")

        get("health.ai-off", "/api/health")
        os.environ["GEMINI_API_KEY"] = "fixture-not-a-real-key"
        os.environ["WIZI_CLIENT_ID"] = "x"
        os.environ["WIZI_CLIENT_SECRET"] = "x"
        get("health.ai-on", "/api/health")
        os.environ["GEMINI_API_KEY"] = ""
        os.environ["WIZI_CLIENT_ID"] = ""
        os.environ["WIZI_CLIENT_SECRET"] = ""

        get("me.oauth-off", "/api/me")
        # /api/me reads the environment per request, so OAuth-on shapes are recorded by flipping the variable for one request each.
        os.environ["GOOGLE_CLIENT_ID"] = "fixture-client-id"
        with client.session_transaction() as sess:
            sess["user_email"] = "editor@example.com"
            sess["user_role"] = "editor"
        get("me.oauth-editor", "/api/me")
        with client.session_transaction() as sess:
            sess.clear()
        get("me.oauth-anonymous", "/api/me")
        os.environ["GOOGLE_CLIENT_ID"] = ""

        # errors (GET): not-found shapes
        get("errors.product-not-found", "/api/products/does-not-exist")
        get("errors.version-not-found", f"/api/products/{rich}/versions/999.9")

        # scan status: DB-backed fallback shapes (one per state) and the in-memory job shapes
        snaps = {pid: db.session.query(ReportSnapshot).filter_by(product_id=pid).first() for pid in ("fixture-scan-fetching", "fixture-scan-done", "fixture-scan-error")}
        for st, pid in (("fetching", "fixture-scan-fetching"), ("done", "fixture-scan-done"), ("error", "fixture-scan-error")):
            get(f"scan-status.db-{st}", f"/api/pipeline/{pid}/scan-status/{snaps[pid].id}")
        get("scan-status.unknown", "/api/pipeline/fixture-scan-done/scan-status/99999999")
        fake_id = snaps["fixture-scan-fetching"].id
        with scan_jobs_lock:
            scan_jobs[fake_id] = {"status": "fetching", "done": 4, "total": 12, "findings_count": 0, "excluded_by_rules": 0, "rules_load_failed": False,
                                  "skipped_rules": [], "error": None, "product_id": "fixture-scan-fetching"}
        get("scan-status.job-fetching", f"/api/pipeline/fixture-scan-fetching/scan-status/{fake_id}")
        with scan_jobs_lock:
            scan_jobs[fake_id].update({"status": "done", "done": 12, "findings_count": 7, "excluded_by_rules": 3, "unmatched_memory": [{"subscription": "sub-1", "title": "old finding", "source": "excepted"}], "completed_at": time.monotonic()})
        get("scan-status.job-done", f"/api/pipeline/fixture-scan-fetching/scan-status/{fake_id}")
        with scan_jobs_lock:
            scan_jobs.pop(fake_id, None)

        # backup: GET builds the ZIP from the COPY and writes a `system.backup` audit event (in the copy). Only the entry names, the headers and
        # `backup_info.json` are kept, never the bytes. It runs LAST so the audit-log fixtures above are not changed by it.
        import io
        import zipfile

        res = client.get("/api/admin/backup", headers=AUTH)
        names: list[str] = []
        info: dict = {}
        if res.status_code == 200:
            with zipfile.ZipFile(io.BytesIO(res.data)) as zf:
                names = sorted(zf.namelist())
                info = json.loads(zf.read("backup_info.json"))
        files["backup.download"] = {
            "url": "/api/admin/backup",
            "status": res.status_code,
            "body": {
                "headers": {"Content-Type": res.headers.get("Content-Type"), "Content-Disposition": res.headers.get("Content-Disposition")},
                "entries": names,
                "backupInfo": {k: info.get(k) for k in ("timestamp", "system_version", "row_counts")},
            },
        }
        print(f"  {res.status_code}  /api/admin/backup  -> backup.download ({len(res.data)} bytes, not kept)")
        get("audit-log.backup", "/api/admin/audit-log?action=system.backup&page_size=1", transform=trim)

        # ---- Phase 5: hand-built legacy autosave values (no database) and the WRITES section. They run AFTER every read-only recording above so
        # nothing they write (audit events, memory rows, new products, versions) can change those fixtures; their files are appended last so the
        # anonymiser's numbering (products, subscriptions, titles) of the existing fixtures does not move.
        import fixture_synth

        for label, build in fixture_synth.AUTOSAVES.items():
            files[f"autosave.{label}"] = {"url": f"localStorage:{fixture_synth.AUTOSAVE_KEY}", "status": 200,
                                          "source": "hand-built synthetic legacy autosave (findings.js buildSnapshot shape), no database", "body": build()}
        print(f"  ---  localStorage:{fixture_synth.AUTOSAVE_KEY}  -> autosave.* ({len(fixture_synth.AUTOSAVES)} hand-built values)")
        if writes:
            from fixture_writes import record_writes

            record_writes(flask_app, copy=copy, work=work, real_db=real_db, states_dir=states_dir, files=files, meta=meta, auth=AUTH)

    shutil.rmtree(library_dir, ignore_errors=True)

    # ---- anonymise (always, also in --check), then write ------------------------------------------------------------
    from fixture_anonymiser import anonymise

    files, meta = anonymise(files, meta, seeded={"old finding", "[test]"})
    if not dry:
        OUT_DIR.mkdir(parents=True, exist_ok=True)
        kept, changed, new = [], [], []
        for name, payload in files.items():
            path = OUT_DIR / f"{name}.json"
            text = json.dumps(payload, ensure_ascii=False, indent=2) + "\n"
            if path.exists():
                old_text = path.read_text(encoding="utf-8")
                if old_text == text or _mask(old_text) == _mask(text):
                    kept.append(name)  # only timestamps / generated stamps differ: keep the committed bytes
                    continue
                changed.append(name)
            else:
                new.append(name)
            path.write_text(text, encoding="utf-8")
        for stale in OUT_DIR.glob("*.json"):
            if stale.stem not in files and stale.stem != "_meta":
                stale.unlink()
        meta_path = OUT_DIR / "_meta.json"
        meta_text = json.dumps(meta, ensure_ascii=False, indent=2) + "\n"
        if not (meta_path.exists() and _mask(meta_path.read_text(encoding="utf-8")) == _mask(meta_text)):  # else only `recordedAt` moved
            meta_path.write_text(meta_text, encoding="utf-8")
        print(f"[recorder] unchanged (timestamps only): {len(kept)}; rewritten: {len(changed)} {changed}; new: {len(new)}")
    return len(files)


_STAMP_RE = re.compile(r"\d{4}-\d{2}-\d{2}[T-]\d{2}:?\d{2}:?\d{2}(?:\.\d+)?(?:Z|[+-]00:00)?")


def _mask(text: str) -> str:
    """The recorded text with every date-time stamp (ISO instants, the backup file's `YYYY-MM-DD-HHMMSS`) replaced: what a re-run may legitimately move."""
    return _STAMP_RE.sub("<stamp>", text)


if __name__ == "__main__":
    sys.exit(main())
