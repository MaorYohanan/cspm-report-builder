"""Aggregated SECR finding: the Wiz "Reference:" line, in the real browser (round 4 addendum).

Same harness as tests/test_smart_templates_v4_vuln_ref_browser.py (temporary COPY of the app on PORT 8765 with its own
brand-new SQLite DB, Playwright + Microsoft Edge, Wiz mocked at the network layer with page.route; never
instance/app.db, never port 8080).

Covers, for the single-query AND the bulk import:
  * a consolidated SECR finding gets ONE "Reference: https://app.wiz.io/findings/secret-findings?filters=..." line, last,
    with the cloudAccount id resolved from the subscription list by the TYPED subscription name, the resource ids of the
    nodes (deduplicated) and the rule name in its original case; no URL in description / impact / recs, no import-only markers;
  * a single-resource SECR finding, and a consolidated one without a real Wiz name (fallback title), get no line;
  * the SECR smart template keeps the line last;
  * a re-import that adds a resource extends the ids of that one line (no duplicate, still last, template lines kept);
  * detail pane and report show a clickable full URL, and the report's 12-line cap does not hide it.
"""
from __future__ import annotations

import json
import time
import urllib.parse

import pytest

from tests.test_bl24_browser import SUB, server, page  # noqa: F401  (fixtures)
from tests.test_smart_templates_v4_vuln_ref_browser import (  # noqa: F401
    EXT_ID, _FINDINGS, _PREPARE, _answer_template_popup, _drop_other_popups, _mock, _unmock, _wait)

BASE = "https://app.wiz.io/findings/secret-findings?filters="
RID = {i: f"{i:08x}-0caa-55fb-9561-5cdce468703d" for i in range(1, 9)}


def _secr(i, name="Private Key", rid="auto", paths=None):
    res = {"name": f"vm-{i}", "nativeType": "compute#instance", "region": "me-west1", "cloudPlatform": "GCP",
           "cloudAccount": {"name": SUB}}
    if rid == "auto":
        res["id"] = RID[i]
    elif rid:
        res["id"] = rid
    node = {"id": f"s-{i}", "name": name, "severity": "HIGH", "status": "OPEN", "type": "PRIVATE_KEY",
            "path": paths or f"/home/u{i}/.ssh/id_rsa", "resource": res}
    if name:
        node["rule"] = {"name": name}
    return node


def _nodes():
    return [_secr(1), _secr(2), _secr(3, paths="/home/u1/.ssh/id_rsa"),                    # Private Key: 3 nodes, 3 resources
            _secr(4, name="OpenAI Project-based API Key in Dedicated Secret Files"),       # one resource only
            {"id": "s-9", "severity": "HIGH", "status": "OPEN", "type": "AWS_KEY", "path": "/a",     # no Wiz name at all
             "resource": {"id": RID[5], "name": "vm-5", "cloudAccount": {"name": SUB}}},
            {"id": "s-10", "severity": "HIGH", "status": "OPEN", "type": "AWS_KEY", "path": "/b",
             "resource": {"id": RID[6], "name": "vm-6", "cloudAccount": {"name": SUB}}}]


def _single_import_keep(pg, sub_text):
    """Single-query SECR import WITHOUT clearing the findings (the re-import tests need the previous result)."""
    pg.evaluate("""(sub) => {
      const sel = document.getElementById('wizi-query-type');
      sel.value = 'secretInstances';
      document.getElementById('wizi-project').value = sub;       // typed, never picked from the autocomplete
      document.getElementById('btn-wizi-fetch').click();
    }""", sub_text)
    pg.wait_for_selector(".wizi-check", state="attached", timeout=15000)
    pg.evaluate("""() => {
      document.querySelectorAll('.toast').forEach(t => t.remove());
      document.querySelectorAll('.wizi-check').forEach(cb => { cb.checked = true; });
      document.getElementById('btn-wizi-import-selected').click();
    }""")
    _wait(pg, "() => document.querySelectorAll('.toast').length > 0", "no toast after the import")


def _single_import(pg, sub_text):
    pg.evaluate(_PREPARE)
    pg.evaluate("() => { document.getElementById('wizi-results').innerHTML = ''; }")
    _single_import_keep(pg, sub_text)


def _bulk_import_keep(pg, sub_text):
    pg.evaluate("""(sub) => {
      document.querySelectorAll('.toast').forEach(t => t.remove());
      document.getElementById('bulk-import-sub').value = sub;     // typed, never picked from the autocomplete
      document.getElementById('btn-bulk-import').click();
    }""", sub_text)
    _wait(pg, "() => document.getElementById('bulk-import-actions').style.display !== 'none'", "bulk results were not rendered")
    pg.evaluate("() => document.getElementById('btn-bulk-select-all').click()")
    pg.evaluate("() => document.getElementById('btn-bulk-import-selected').click()")
    pg.wait_for_selector("#confirm-yes", timeout=10000)
    pg.evaluate("() => document.getElementById('confirm-yes').click()")      # "add to existing"
    _wait(pg, "() => document.querySelectorAll('.toast').length > 0", "no toast after the bulk import")


def _bulk_import(pg, sub_text):
    pg.evaluate(_PREPARE)
    _bulk_import_keep(pg, sub_text)


def _by_title(pg, title_start):
    fs = [f for f in pg.evaluate(_FINDINGS) if f["title"].lower().startswith(title_start.lower())]
    return fs


def _decode(line):
    assert line.startswith("Reference: " + BASE), line
    return json.loads(urllib.parse.unquote(line[len("Reference: " + BASE):].replace("+", " ")))


def _check_private_key(f, ids, template_applied=True):
    wiz = [l for l in f["technical"] if l.startswith("Reference:")]
    assert len(wiz) == 1 and f["technical"][-1] == wiz[0], f["technical"]          # one line, the last one
    filters = _decode(wiz[0])
    assert list(filters) == ["severity", "status", "resourceId", "cloudAccount", "name"], list(filters)
    assert filters["cloudAccount"] == {"equals": [EXT_ID]}                            # resolved from the subscription list by NAME
    assert filters["name"] == {"equals": ["Private Key"]}                              # original case, as in the title
    assert filters["resourceId"] == {"equals": ids}                                   # unique, in node order
    assert " " not in wiz[0][len("Reference: "):] and "%20" not in wiz[0] and "Private+Key" in wiz[0] and "private+key" not in wiz[0]                                 # '+' for the space of the name
    assert f["wizRef"] is None and f["wizRefAlways"] is None                          # import-only markers never stay
    for field in ("description", "recs"):
        assert "app.wiz.io" not in json.dumps(f[field], ensure_ascii=False), field   # the URL lives in the technical line only
    if template_applied:
        assert f["description"] != "זוהה סוד חשוף מסוג PRIVATE_KEY — 3 מופעים זוהו", f["description"]


def _check_others_have_no_line(pg):
    openai = _by_title(pg, "OpenAI Project-based API Key")
    assert len(openai) == 1 and not any(l.startswith("Reference:") for l in openai[0]["technical"]), openai   # single resource
    fallback = _by_title(pg, "Secret Finding s-9")
    assert len(fallback) == 1 and not any(l.startswith("Reference:") for l in fallback[0]["technical"]), fallback  # nothing invented


def _private_key(pg):
    fs = _by_title(pg, "Private Key")
    assert len(fs) == 1, fs
    return fs[0]


def test_single_query_consolidated_secr_gets_one_last_reference_with_the_resource_ids(page, server):
    nodes = _nodes()
    _mock(page, {"secretInstances": nodes})
    try:
        _single_import(page, SUB)
        assert _answer_template_popup(page), "the smart-template popup was not offered after the SECR import"
        _drop_other_popups(page)
        f = _private_key(page)
        _check_private_key(f, [RID[1], RID[2], RID[3]])
        _check_others_have_no_line(page)
        assert any(l.startswith("Affected Paths (3)") or l.startswith("Affected Paths (2)") for l in f["technical"])
        assert page.page_errors == []
    finally:
        _unmock(page)


def test_bulk_consolidated_secr_gets_one_last_reference_with_the_resource_ids(page, server):
    _mock(page, {"secretInstances": _nodes()})
    try:
        _bulk_import(page, SUB)
        assert _answer_template_popup(page), "the smart-template popup was not offered after the bulk import"
        _drop_other_popups(page)
        f = _private_key(page)
        _check_private_key(f, [RID[1], RID[2], RID[3]])
        _check_others_have_no_line(page)
        assert page.page_errors == []
    finally:
        _unmock(page)


def test_unknown_subscription_name_gives_no_link(page, server):
    nodes = _nodes()
    for n in nodes:
        n["resource"]["cloudAccount"]["name"] = "Not-In-The-List"
    _mock(page, {"secretInstances": nodes})
    try:
        _single_import(page, "Not-In-The-List")
        _answer_template_popup(page)
        _drop_other_popups(page)
        f = _private_key(page)
        assert not any(l.startswith("Reference:") for l in f["technical"]), f["technical"]
        assert page.page_errors == []
    finally:
        _unmock(page)


def test_nodes_without_resource_id_give_a_link_without_the_resource_filter(page, server):
    """A node without a resource id: the link then keeps severity / status / account / name."""
    nodes = [_secr(i, rid=None) for i in (1, 2, 3)]
    _mock(page, {"secretInstances": nodes})
    try:
        _single_import(page, SUB)
        _answer_template_popup(page)
        _drop_other_popups(page)
        f = _private_key(page)
        filters = _decode(f["technical"][-1])
        assert list(filters) == ["severity", "status", "cloudAccount", "name"], list(filters)
        assert page.page_errors == []
    finally:
        _unmock(page)


def _reimport_nodes():
    return [_secr(3, paths="/home/u1/.ssh/id_rsa"), _secr(7, paths="/srv/new/key.pem"), _secr(7, paths="/srv/new/key2.pem")]


def _check_merged(pg, before_len):
    f = _private_key(pg)
    wiz = [l for l in f["technical"] if l.startswith("Reference:")]
    assert len(wiz) == 1 and f["technical"][-1] == wiz[0], f["technical"]              # no duplicate, still last
    assert _decode(wiz[0])["resourceId"] == {"equals": [RID[1], RID[2], RID[3], RID[7]]}   # extended, no repeats
    assert len(f["technical"]) == before_len                                           # nothing else added or lost
    assert any(l.startswith("Affected Paths (") and "/srv/new/key.pem" in l for l in f["technical"])
    assert f["description"] != "זוהה סוד חשוף מסוג PRIVATE_KEY — 3 מופעים זוהו"        # the template text was kept
    assert "app.wiz.io" not in json.dumps(f["recs"], ensure_ascii=False)
    assert f["wizRef"] is None and f["wizRefAlways"] is None


@pytest.mark.parametrize("path", ["single", "bulk"])
def test_reimport_extends_the_ids_of_the_one_line_and_keeps_the_template(page, server, path):
    nodes_by_type = {"secretInstances": _nodes()}
    _mock(page, nodes_by_type)
    try:
        do = _single_import if path == "single" else _bulk_import
        do(page, SUB)
        assert _answer_template_popup(page), "the smart-template popup was not offered"
        _drop_other_popups(page)
        before = _private_key(page)
        assert before["technical"][-1].startswith("Reference: " + BASE)
        before_len = len(before["technical"])
        nodes_by_type["secretInstances"] = _reimport_nodes()          # same dict the mock reads: one known resource, one new
        (_single_import_keep if path == "single" else _bulk_import_keep)(page, SUB)
        _drop_other_popups(page)
        _check_merged(page, before_len)
        assert len(_by_title(page, "Private Key")) == 1               # merged into the existing finding, not a second one
        assert page.page_errors == []
    finally:
        _unmock(page)


def test_detail_pane_and_report_show_a_clickable_full_url_and_the_cap_does_not_hide_it(page, server):
    _mock(page, {"secretInstances": _nodes()})
    try:
        _single_import(page, SUB)
        _answer_template_popup(page)
        _drop_other_popups(page)
        res = page.evaluate("""async () => {
          const { state } = await import('/static/js/src/state.js');
          const { renderFindingsTable, renderDetailTab, buildReportHtml } = await import('/static/js/src/findings.js');
          const idx = state.findings.findIndex(f => f.title === 'Private Key');
          const f = state.findings[idx];
          const url = f.technical[f.technical.length - 1].replace(/^Reference:\\s*/, '');
          // push the finding past the report's 12-line cap with lines BEFORE the Reference line
          const ref = f.technical.pop();
          for (let i = 0; i < 14; i++) f.technical.push('Extra line ' + i);
          f.technical.push(ref);
          state.selectedFindingIndex = idx;
          state.activeDetailTab = 'technical';
          renderFindingsTable();
          renderDetailTab();
          const body = document.getElementById('findings-detail-body');
          const pane = [...body.querySelectorAll('a')].map(a => ({href: a.getAttribute('href'), text: a.textContent, target: a.target, dir: a.dir}));
          const doc = new DOMParser().parseFromString(buildReportHtml({}), 'text/html');
          const card = [...doc.querySelectorAll('.finding-card')].find(c => c.textContent.includes('Extra line 0'));    // the only card with the added lines
          const lis = [...card.querySelectorAll('.detail-box li')].map(li => li.textContent);
          const links = [...card.querySelectorAll('a.finding-link')].map(a => ({href: a.getAttribute('href'), text: a.textContent}));
          return { url, pane, lis, links };
        }""")
        url = res["url"]
        assert url.startswith(BASE) and len(url) > 200
        NAME = "פתיחה ב-Wiz"                                                                       # round 7: the visible text is a NAME, href the full URL
        assert res["pane"] == [{"href": url, "text": NAME, "target": "_blank", "dir": "rtl"}]      # href = full, real URL, not shortened
        assert res["lis"][-1] == "Reference: " + NAME                                             # shown after the cap note, last
        assert not any("http" in l for l in res["lis"])                                           # no URL text in the card's technical list
        assert any(l.startswith("... ועוד") and "פריטים נוספים" in l for l in res["lis"])       # the 12-line cap did apply
        assert {"href": url, "text": NAME} in res["links"]
        assert page.page_errors == []
    finally:
        _unmock(page)
