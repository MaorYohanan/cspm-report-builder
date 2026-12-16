"""Multi-value pair rules: one "title + path / resource / namespace" rule with several second values, each with its own operator."""
from __future__ import annotations

import json

import pytest

from backend.routes.wiz import _pattern_problem
from backend.services.exclude_matching import (
    MAX_PAIR_PATTERN_LEN, MAX_PAIR_VALUES, ExcludeMatcher, pair_second_values,
)

TITLE = "Private Key in Certificates and Keys"
PATHS = [
    {"operator": "contains", "value": "/var/lib/kubelet/pki/kubelet-server-"},
    {"operator": "contains", "value": "/var/amazon/efs/privateKey.pem"},
]


def rule(field="title_path", operator="contains", title=TITLE, values=PATHS, key="path", rid=1):
    return {"id": rid, "field": field, "operator": operator, "active": True,
            "pattern": json.dumps({"title": title, key: values})}


# ── matching ────────────────────────────────────────────────────────────────
@pytest.mark.parametrize("paths,expected", [
    (["/var/lib/kubelet/pki/kubelet-server-2026.pem"], True),     # first value
    (["/var/amazon/efs/privateKey.pem"], True),                  # second value
    (["/etc/ssl/other.pem", "/var/amazon/efs/privateKey.pem"], True),   # ANY path of the finding
    (["/etc/ssl/other.pem"], False),
    ([], False),
])
def test_any_second_value_matches(paths, expected):
    assert ExcludeMatcher([rule()]).matches_values(TITLE, "SECR", paths, None) is expected


def test_title_is_still_required():
    assert ExcludeMatcher([rule()]).matches_values("Something else", "SECR", ["/var/amazon/efs/privateKey.pem"], None) is False


def test_each_value_uses_its_own_operator():
    values = [{"operator": "startsWith", "value": "/var/lib"}, {"operator": "regex", "value": r"\.pem$"}, {"operator": "contains", "value": "/zzz/"}]
    m = ExcludeMatcher([rule(operator="contains", values=values)])
    assert m.matches_values(TITLE, "SECR", ["/var/lib/x.txt"], None) is True      # startsWith
    assert m.matches_values(TITLE, "SECR", ["/opt/key.PEM"], None) is True        # regex, case-insensitive
    assert m.matches_values(TITLE, "SECR", ["/opt/a/zzz/b"], None) is True        # contains
    assert m.matches_values(TITLE, "SECR", ["/opt/key.txt"], None) is False
    # startsWith must not behave like contains: "/x/var/lib" does not START with "/var/lib"
    assert m.matches_values(TITLE, "SECR", ["/x/var/lib/y"], None) is False


def test_title_operator_is_the_rule_operator_not_a_values_operator():
    m = ExcludeMatcher([rule(operator="startsWith", title="private key", values=[{"operator": "contains", "value": ".pem"}])])
    assert m.matches_values("Private Key found", "SECR", ["/a/b.pem"], None) is True
    assert m.matches_values("A Private Key found", "SECR", ["/a/b.pem"], None) is False


@pytest.mark.parametrize("field,key,kw", [
    ("title_resource", "resource", {"resource": "role-x"}),
    ("title_namespace", "namespace", {"namespace": "kube-system"}),
])
def test_works_for_resource_and_namespace_rules(field, key, kw):
    r = rule(field=field, key=key, title="t", values=[{"operator": "contains", "value": "nomatch"}, {"operator": "startsWith", "value": next(iter(kw.values()))[:4]}])
    assert ExcludeMatcher([r]).matches_values("t", "c", [], kw.get("resource"), kw.get("namespace")) is True
    assert ExcludeMatcher([r]).matches_values("t", "c", [], "zzz" if key == "resource" else None, "zzz" if key == "namespace" else None) is False


def test_legacy_string_shape_still_uses_the_rule_operator():
    legacy = {"id": 2, "field": "title_path", "operator": "contains", "active": True,
              "pattern": json.dumps({"title": "private key", "path": ".pem"})}
    m = ExcludeMatcher([legacy])
    assert len(m) == 1 and m.matches_values("Private Key", "SECR", ["/a/b.PEM"], None) is True


@pytest.mark.parametrize("values", [
    [],                                                                     # empty list
    [{"operator": "contains"}],                                             # missing value
    [{"operator": "nope", "value": "x"}],                                   # unknown operator
    [{"operator": "contains", "value": "  "}],                              # blank value
    [{"operator": "contains", "value": "x", "extra": 1}],                   # extra key
    ["just a string"],                                                      # not an object
    [{"operator": "contains", "value": "x"}] * (MAX_PAIR_VALUES + 1),       # too many
])
def test_malformed_lists_are_skipped_not_applied(values):
    assert pair_second_values(values) is None
    m = ExcludeMatcher([rule(values=values)])
    assert len(m) == 0 and m.skipped_ids == [1]


def test_unsafe_regex_in_one_value_skips_the_whole_rule():
    values = [{"operator": "contains", "value": "/ok"}, {"operator": "regex", "value": "(a+)+$"}]
    m = ExcludeMatcher([rule(values=values)])
    assert len(m) == 0 and m.skipped_ids == [1]


# ── validation (the API's own check) ────────────────────────────────────────
def problem(**kw):
    r = rule(**kw)
    return _pattern_problem(r["field"], r["pattern"], r["operator"])


def test_valid_multi_value_rule_is_accepted():
    assert problem() is None


def test_one_value_with_a_different_operator_than_the_rule_is_accepted():
    assert problem(values=[{"operator": "regex", "value": r"^/a/.*\.pem$"}]) is None


@pytest.mark.parametrize("values,code", [
    ([], "pair_malformed"),
    ([{"operator": "bad", "value": "x"}], "pair_malformed"),
    ([{"operator": "contains", "value": " "}], "pair_malformed"),
    ([{"operator": "contains", "value": "x"}] * (MAX_PAIR_VALUES + 1), "pair_malformed"),
    ([{"operator": "contains", "value": "x" * 501}], "pattern_too_long"),
    ([{"operator": "regex", "value": "(a+)+$"}], "regex_unsafe"),
    ([{"operator": "regex", "value": "("}], "regex_unsafe"),
])
def test_invalid_values_are_rejected_with_a_code(values, code):
    got = problem(values=values)
    assert got is not None and got[0] == code


def test_regex_title_is_checked_with_the_rule_operator_even_when_values_are_plain():
    got = problem(operator="regex", title="(a+)+$", values=[{"operator": "contains", "value": "x"}])
    assert got is not None and got[0] == "regex_unsafe"


def test_contains_rule_does_not_regex_check_a_plain_value_that_looks_like_a_regex():
    assert problem(values=[{"operator": "contains", "value": "(a+)+$"}]) is None


def test_pair_rule_may_pass_500_chars_but_not_the_pair_cap():
    many = [{"operator": "contains", "value": f"/some/long/path/number/{i:02d}/" + "x" * 60} for i in range(10)]
    r = rule(values=many)
    assert 500 < len(r["pattern"]) <= MAX_PAIR_PATTERN_LEN and problem(values=many) is None
    too_big = [{"operator": "contains", "value": "y" * 400}] * 12
    got = problem(values=too_big)
    assert got is not None and got[0] == "pattern_too_long"


def test_pair_title_is_capped_at_500_like_the_matcher_requires():
    # a title the scan-time matcher would refuse must not be storable (it would be skipped silently)
    for second in ("x", [{"operator": "contains", "value": "x"}]):
        pattern = json.dumps({"title": "a" * 501, "path": second})
        got = _pattern_problem("title_path", pattern, "contains")
        assert got is not None and got[0] == "pattern_too_long"
        assert len(ExcludeMatcher([{"id": 1, "field": "title_path", "operator": "contains", "active": True, "pattern": pattern}])) == 0
    assert _pattern_problem("title_path", json.dumps({"title": "a" * 500, "path": "x"}), "contains") is None


@pytest.mark.parametrize("op", [[1], {"a": 1}, 5, None, True])
def test_non_string_operator_is_a_400_not_a_500(op, client):
    body = {"field": "title_path", "operator": "contains", "pattern": json.dumps({"title": "a", "path": [{"operator": op, "value": "x"}]})}
    res = client.post("/api/wizi/exclude-rules", json=body)
    assert res.status_code == 400 and res.get_json()["code"] == "pair_malformed"


def test_plain_rules_keep_the_500_cap():
    assert _pattern_problem("title", "x" * 500, "contains") is None
    got = _pattern_problem("title", "x" * 501, "contains")
    assert got is not None and got[0] == "pattern_too_long"


def test_a_string_second_value_is_still_valid():
    assert _pattern_problem("title_path", json.dumps({"title": "a", "path": "/p"}), "contains") is None


# ── API round trip ──────────────────────────────────────────────────────────
@pytest.fixture
def client():
    from flask import Flask
    from backend.database import db as _db
    from backend.routes.wiz import wiz_bp
    import backend.models  # noqa: F401
    app = Flask(__name__)
    app.config.update(TESTING=True, SQLALCHEMY_DATABASE_URI="sqlite:///:memory:", SQLALCHEMY_TRACK_MODIFICATIONS=False)
    _db.init_app(app)
    app.register_blueprint(wiz_bp)
    with app.app_context():
        _db.create_all()
        yield app.test_client()
        _db.session.remove()
        _db.drop_all()


def test_create_list_update_and_duplicate_over_the_api(client):
    body = {"field": "title_path", "operator": "contains", "pattern": json.dumps({"title": TITLE, "path": PATHS})}
    res = client.post("/api/wizi/exclude-rules", json=body)
    assert res.status_code == 201
    rid = res.get_json()["rule"]["id"]
    stored = json.loads(client.get("/api/wizi/exclude-rules").get_json()["rules"][0]["pattern"])
    assert stored["path"] == PATHS
    # the same rule again is a duplicate; a different list of values is not
    assert client.post("/api/wizi/exclude-rules", json=body).status_code == 409
    other = dict(body, pattern=json.dumps({"title": TITLE, "path": PATHS[:1]}))
    assert client.post("/api/wizi/exclude-rules", json=other).status_code == 201
    bad = client.put(f"/api/wizi/exclude-rules/{rid}", json={"pattern": json.dumps({"title": TITLE, "path": []})})
    assert bad.status_code == 400 and bad.get_json()["code"] == "pair_malformed"


def test_duplicates_compare_the_parsed_rule_not_the_json_text(client):
    first = {"field": "title_path", "operator": "contains", "pattern": json.dumps({"title": "T", "path": "/A"})}
    assert client.post("/api/wizi/exclude-rules", json=first).status_code == 201
    same_as_list = {**first, "pattern": json.dumps({"path": [{"operator": "contains", "value": "/a"}], "title": "t"}, indent=2)}
    assert client.post("/api/wizi/exclude-rules", json=same_as_list).status_code == 409    # list on the rule's operator, other key order / spacing / case
    other_method = {**first, "pattern": json.dumps({"title": "T", "path": [{"operator": "regex", "value": "/a"}]})}
    assert client.post("/api/wizi/exclude-rules", json=other_method).status_code == 201     # another method is another rule
