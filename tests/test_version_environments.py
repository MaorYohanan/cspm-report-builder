"""Versions are numbered per (product, environment) (user round 2026-12-07, item h; plan .plan/ui-upgrade/version-environments.md).

Run with:
    python -m pytest tests/test_version_environments.py -v
"""
from __future__ import annotations

import os
import sqlite3

import pytest
from sqlalchemy import create_engine, text

from backend.services.sqlite_schema import add_snapshot_environment, snapshots_need_environment

PRODUCT = {"name": "Env Product", "owner": "Owner", "ownerEmail": "owner@example.com", "env": "prod", "subscriptionIds": ["sub-001"]}


def _pid(client) -> str:
    return client.post("/api/products", json=PRODUCT).get_json()["id"]


def _save(client, pid, env=None, kind="minor", findings=None):
    body = {"type": kind, "notes": "n", "snapshot": {"findings": findings or [], "meta": {"reportVersion": "1.0"}}}
    if env is not None:
        body["environment"] = env
    return client.post(f"/api/products/{pid}/versions", json=body)


# ---------------------------------------------------------------------------
# numbering, addressing
# ---------------------------------------------------------------------------

class TestNumberingPerEnvironment:
    def test_prod_and_dev_both_start_at_1_0(self, client):
        pid = _pid(client)
        a = _save(client, pid, "prod")
        b = _save(client, pid, "dev")
        assert (a.status_code, b.status_code) == (201, 201)
        assert a.get_json()["version"] == "1.0" and a.get_json()["environment"] == "prod"
        assert b.get_json()["version"] == "1.0" and b.get_json()["environment"] == "dev"

    def test_no_environment_is_its_own_line_and_stays_the_default(self, client):
        pid = _pid(client)
        assert _save(client, pid).get_json()["environment"] == ""
        assert _save(client, pid, "prod").get_json()["version"] == "1.0"

    def test_a_draft_blocks_only_its_own_environment(self, client):
        pid = _pid(client)
        assert _save(client, pid, "prod").status_code == 201  # a draft of prod
        assert _save(client, pid, "prod").status_code == 409  # a second one in prod is refused
        assert _save(client, pid, "dev").status_code == 201  # dev has its own line
        # the draft update of one environment never touches the other
        assert _save(client, pid, "dev", kind="draft").get_json()["environment"] == "dev"

    def test_next_version_after_publish_counts_inside_the_environment(self, client):
        pid = _pid(client)
        _save(client, pid, "prod")
        client.post(f"/api/products/{pid}/versions/1.0/publish?env=prod")
        _save(client, pid, "dev")
        client.post(f"/api/products/{pid}/versions/1.0/publish?env=dev")
        assert _save(client, pid, "prod", kind="major").get_json()["version"] == "2.0"
        assert _save(client, pid, "dev", kind="minor").get_json()["version"] == "1.1"

    def test_invalid_environment_is_a_400(self, client):
        pid = _pid(client)
        assert _save(client, pid, "staging").status_code == 400
        assert _save(client, pid, 5).status_code == 400
        assert client.get(f"/api/products/{pid}/versions/1.0?env=staging").status_code == 400

    def test_environment_is_case_insensitive_and_blank_means_none(self, client):
        pid = _pid(client)
        assert _save(client, pid, " PROD ").get_json()["environment"] == "prod"
        assert _save(client, pid, "  ").get_json()["environment"] == ""


class TestAddressing:
    def test_get_with_env_returns_that_environments_version(self, client):
        pid = _pid(client)
        _save(client, pid, "prod", findings=[{"id": "A-1", "severity": "high"}])
        _save(client, pid, "dev", findings=[{"id": "B-1", "severity": "low"}, {"id": "B-2", "severity": "low"}])
        prod = client.get(f"/api/products/{pid}/versions/1.0?env=prod").get_json()
        dev = client.get(f"/api/products/{pid}/versions/1.0?env=dev").get_json()
        assert [f["id"] for f in prod["findings"]] == ["A-1"] and prod["environment"] == "prod"
        assert [f["id"] for f in dev["findings"]] == ["B-1", "B-2"] and dev["environment"] == "dev"

    def test_a_number_held_by_two_environments_is_ambiguous_without_env(self, client):
        pid = _pid(client)
        _save(client, pid, "prod")
        _save(client, pid, "dev")
        rv = client.get(f"/api/products/{pid}/versions/1.0")
        assert rv.status_code == 400 and rv.get_json()["error"] == "ambiguous"
        assert client.post(f"/api/products/{pid}/versions/1.0/publish").status_code == 400
        assert client.delete(f"/api/products/{pid}/versions/1.0").status_code == 400

    def test_old_addresses_keep_working_when_the_number_is_unique(self, client):
        pid = _pid(client)
        _save(client, pid)  # environment ''
        assert client.get(f"/api/products/{pid}/versions/1.0").status_code == 200
        assert client.post(f"/api/products/{pid}/versions/1.0/publish").status_code == 200

    def test_unknown_environment_pair_is_a_404(self, client):
        pid = _pid(client)
        _save(client, pid, "prod")
        assert client.get(f"/api/products/{pid}/versions/1.0?env=dev").status_code == 404

    def test_publish_and_delete_act_on_the_named_environment_only(self, client):
        pid = _pid(client)
        _save(client, pid, "prod")
        _save(client, pid, "dev")
        assert client.post(f"/api/products/{pid}/versions/1.0/publish?env=prod").get_json()["status"] == "published"
        rows = {r["environment"]: r["status"] for r in client.get(f"/api/products/{pid}/versions").get_json()}
        assert rows == {"prod": "published", "dev": "draft"}
        assert client.delete(f"/api/products/{pid}/versions/1.0?env=dev").status_code == 200
        assert [r["environment"] for r in client.get(f"/api/products/{pid}/versions").get_json()] == ["prod"]

    def test_list_carries_the_environment_of_every_row(self, client):
        pid = _pid(client)
        _save(client, pid, "prod")
        _save(client, pid, "dev")
        _save(client, pid)
        assert sorted(r["environment"] for r in client.get(f"/api/products/{pid}/versions").get_json()) == ["", "dev", "prod"]


class TestProductAndExceptions:
    def test_exceptions_of_every_environment_stay_listed(self, client):
        pid = _pid(client)
        exc = lambda i: [{"id": f"X-{i}", "title": f"t{i}", "severity": "high", "exception": {"active": True, "reason": "r"}}]
        _save(client, pid, "prod", findings=exc(1))
        client.post(f"/api/products/{pid}/versions/1.0/publish?env=prod")
        _save(client, pid, "dev", findings=exc(2))
        client.post(f"/api/products/{pid}/versions/1.0/publish?env=dev")  # published AFTER prod: prod's exception must not vanish
        ids = {r["findingId"] for r in client.get("/api/exceptions").get_json() if r.get("findingId")}
        assert ids == {"X-1", "X-2"}

    def test_the_products_latest_version_is_its_newest_snapshot(self, client):
        pid = _pid(client)
        _save(client, pid, "prod")
        client.post(f"/api/products/{pid}/versions/1.0/publish?env=prod")
        _save(client, pid, "prod", kind="major")  # prod 2.0 (draft)
        assert client.get(f"/api/products/{pid}").get_json()["latestVersion"] == "2.0"
        client.post(f"/api/products/{pid}/versions/2.0/publish?env=prod")
        _save(client, pid, "dev")  # dev 1.0 is now the newest snapshot
        assert client.get(f"/api/products/{pid}").get_json()["latestVersion"] == "1.0"


def test_next_major_version_is_per_environment(app):
    from backend.database import db
    from backend.models import Product, ReportSnapshot
    from backend.routes.pipeline import _next_major_version
    from datetime import UTC, datetime

    db.session.add(Product(id="p", name="P", owner="o", owner_email="o@example.com", env="", subscription_ids=[]))
    db.session.add(ReportSnapshot(product_id="p", version="3.0", environment="prod", version_type="major", status="published", saved_at=datetime.now(UTC), risk_score=0, snapshot_data={}))
    db.session.commit()
    assert _next_major_version("p", "prod") == ("4.0", "major")
    assert _next_major_version("p", "dev") == ("1.0", "major")
    assert _next_major_version("p") == ("1.0", "major")  # '' = no environment: its own line


# ---------------------------------------------------------------------------
# the SQLite rebuild of an existing database
# ---------------------------------------------------------------------------

_OLD_SCHEMA = [
    "CREATE TABLE products (id VARCHAR(100) NOT NULL PRIMARY KEY, name VARCHAR(200))",
    "CREATE TABLE report_snapshots (id INTEGER NOT NULL, product_id VARCHAR(100) NOT NULL, version VARCHAR(20) NOT NULL, "
    "report_version VARCHAR(20) NOT NULL, version_notes TEXT, version_type VARCHAR(20) NOT NULL, status VARCHAR(20) NOT NULL, "
    "saved_at DATETIME NOT NULL, published_at DATETIME, risk_score INTEGER NOT NULL, snapshot_data JSON NOT NULL, "
    "PRIMARY KEY (id), UNIQUE (product_id, version), FOREIGN KEY(product_id) REFERENCES products (id))",
    "CREATE INDEX ix_report_snapshots_product_id ON report_snapshots (product_id)",
    "CREATE INDEX ix_report_snapshots_status ON report_snapshots (status)",
    "CREATE TABLE findings (id INTEGER NOT NULL, snapshot_id INTEGER NOT NULL, finding_data JSON NOT NULL, PRIMARY KEY (id), "
    "FOREIGN KEY(snapshot_id) REFERENCES report_snapshots (id))",
]


@pytest.fixture
def old_db(tmp_path):
    path = str(tmp_path / "old.db")
    con = sqlite3.connect(path)
    for sql in _OLD_SCHEMA:
        con.execute(sql)
    con.execute("INSERT INTO products VALUES ('p', 'P')")
    for i, (ver, status) in enumerate([("1.0", "published"), ("2.0", "draft")], start=1):
        con.execute(
            "INSERT INTO report_snapshots (id, product_id, version, report_version, version_type, status, saved_at, risk_score, snapshot_data) "
            "VALUES (?, 'p', ?, '1.0', 'major', ?, '2026-01-01 00:00:00', 5, '{}')", (i * 10, ver, status),
        )
        con.execute("INSERT INTO findings (snapshot_id, finding_data) VALUES (?, '{}')", (i * 10,))
    con.commit()
    con.close()
    return path


class TestRebuild:
    def test_rows_ids_and_findings_survive_and_every_row_gets_no_environment(self, old_db, tmp_path):
        eng = create_engine(f"sqlite:///{old_db}")
        with eng.connect() as c:
            assert snapshots_need_environment(c) is True
            assert add_snapshot_environment(c, db_path=old_db, backup_dir=str(tmp_path / "bk")) is True
            c.commit()
            assert snapshots_need_environment(c) is False
            rows = c.execute(text("SELECT id, version, status, environment FROM report_snapshots ORDER BY id")).fetchall()
            assert [tuple(r) for r in rows] == [(10, "1.0", "published", ""), (20, "2.0", "draft", "")]
            assert c.execute(text("SELECT COUNT(*) FROM findings")).scalar() == 2
            assert c.execute(text("PRAGMA foreign_key_check")).fetchall() == []
            # findings still point at report_snapshots (not at a renamed copy)
            assert "REFERENCES report_snapshots" in c.execute(text("SELECT sql FROM sqlite_master WHERE name='findings'")).scalar()
        eng.dispose()

    def test_the_same_number_can_now_live_in_two_environments_but_not_twice_in_one(self, old_db):
        eng = create_engine(f"sqlite:///{old_db}")
        ins = ("INSERT INTO report_snapshots (product_id, version, environment, report_version, version_type, status, saved_at, risk_score, snapshot_data) "
               "VALUES ('p', '1.0', :e, '1.0', 'major', 'draft', '2026-01-01 00:00:00', 0, '{}')")
        with eng.connect() as c:
            add_snapshot_environment(c)
            c.commit()
            c.execute(text(ins), {"e": "dev"})
            c.commit()
            with pytest.raises(Exception):
                c.execute(text(ins), {"e": "dev"})
            c.rollback()
            with pytest.raises(Exception):  # '' already holds 1.0 (the migrated row)
                c.execute(text(ins), {"e": ""})
            c.rollback()
        eng.dispose()

    def test_a_backup_is_written_first_and_a_second_run_is_a_no_op(self, old_db, tmp_path):
        bk = tmp_path / "bk"
        eng = create_engine(f"sqlite:///{old_db}")
        with eng.connect() as c:
            assert add_snapshot_environment(c, db_path=old_db, backup_dir=str(bk)) is True
            c.commit()
            assert add_snapshot_environment(c, db_path=old_db, backup_dir=str(bk)) is False
        eng.dispose()
        files = os.listdir(bk)
        assert len(files) == 1 and files[0].startswith("pre-environment-")
        # the backup is the OLD shape with its data
        con = sqlite3.connect(str(bk / files[0]))
        assert "environment" not in {r[1] for r in con.execute("PRAGMA table_info(report_snapshots)")}
        assert con.execute("SELECT COUNT(*) FROM report_snapshots").fetchone()[0] == 2
        con.close()

    def test_a_fresh_database_is_left_alone(self, app):
        from backend.database import db
        assert snapshots_need_environment(db.session.connection()) is False


class TestProductListEnvironments:
    def test_list_reports_the_environments_and_where_a_draft_is_open(self, client):
        pid = _pid(client)
        _save(client, pid, "prod")
        client.post(f"/api/products/{pid}/versions/1.0/publish?env=prod")
        _save(client, pid, "dev")  # dev 1.0 stays a draft
        row = next(r for r in client.get("/api/products").get_json() if r["id"] == pid)
        assert row["environments"] == ["dev", "prod"]
        assert row["draftEnvironments"] == ["dev"]

    def test_a_product_without_environments_or_drafts_has_empty_lists(self, client):
        pid = _pid(client)
        row = next(r for r in client.get("/api/products").get_json() if r["id"] == pid)
        assert row["environments"] == [] and row["draftEnvironments"] == []

    def test_the_no_environment_draft_is_listed_as_the_empty_string(self, client):
        pid = _pid(client)
        _save(client, pid)
        row = next(r for r in client.get("/api/products").get_json() if r["id"] == pid)
        assert row["draftEnvironments"] == [""]
