"""Clickable links, real browser (review round 3): the findings detail pane, the HTML / PDF report and the
finding-form template dropdown (Reference lines are merged into the technical textarea).

Runs the real page in Playwright (Microsoft Edge) against a temporary COPY of the app on PORT 8765 with a brand-new
DB inside the temp copy (never instance/app.db, never port 8080). Fixtures come from tests/test_bl24_browser.py.
"""
from __future__ import annotations

import pytest

from tests.test_bl24_browser import server, page  # noqa: F401  (fixtures)

WIZ = ("https://app.wiz.io/findings/configuration-findings/cloud#%7E%28filters%7E%28status%7E%28equals%7E%28%7E%27OPEN"
       "%29%29%7Erule%7E%28equals%7E%28%7E%27b195549b-73f6%29%29%29%29")

_SETUP = """
async (args) => {
  const { state } = await import('/static/js/src/state.js');
  const { renderFindingsTable, renderDetailTab } = await import('/static/js/src/findings.js');
  state.findings.length = 0;
  state.findings.push({
    id: 'CSPM-001', category: 'CSPM', title: 'T', severity: 'high',
    description: 'ראו [Advisory](https://app.wiz.io/boards/threat-center/a1) לפרטים, או https://docs.example/x.',
    impact: '<script>window.__xss = 1</script> impact',
    technical: Array.from({length: 15}, (_, i) => 'Item ' + (i + 1)).concat(['Reference: https://docs.example/advisory', 'Reference: ' + args.wiz]),
    policies: [], recs: ['לפי **ההנחיות** ב-[Wiz](https://app.wiz.io/x(y)).'], priority: '', owner: '', evidence: []
  });
  state.selectedFindingIndex = 0;
  state.activeDetailTab = 'technical';
  renderFindingsTable();
  renderDetailTab();
  return true;
}
"""


def test_detail_pane_links_are_clickable_and_safe(page):
    page.evaluate(_SETUP, {"wiz": WIZ})
    res = page.evaluate("""async () => {
      const { state } = await import('/static/js/src/state.js');
      const { renderDetailTab } = await import('/static/js/src/findings.js');
      const out = {};
      for (const tab of ['technical', 'description', 'impact', 'recs']) {
        state.activeDetailTab = tab;
        renderDetailTab();
        const body = document.getElementById('findings-detail-body');
        out[tab] = [...body.querySelectorAll('a')].map(a => ({href: a.getAttribute('href'), text: a.textContent, target: a.target, rel: a.rel, dir: a.dir}));
        out[tab + '_text'] = body.textContent;
      }
      out.xss = window.__xss || 0;
      out.scripts = document.querySelectorAll('#findings-detail-body script').length;
      return out;
    }""")
    tech = res["technical"]
    assert [a["href"] for a in tech] == ["https://docs.example/advisory", WIZ]
    assert [a["text"] for a in tech] == ["https://docs.example/advisory", WIZ]                # real, full URL as the link text
    assert all(a["target"] == "_blank" and "noopener" in a["rel"] and a["dir"] == "ltr" for a in tech)
    desc = res["description"]
    assert [(a["href"], a["text"]) for a in desc] == [("https://app.wiz.io/boards/threat-center/a1", "Advisory"), ("https://docs.example/x", "https://docs.example/x")]
    assert res["description_text"].rstrip().endswith(".")                                       # the sentence-ending dot stays outside the link
    assert res["xss"] == 0 and res["scripts"] == 0 and "<script>" in res["impact_text"]         # shown as text, not executed
    assert [(a["href"], a["text"]) for a in res["recs"]] == [("https://app.wiz.io/x(y)", "Wiz")]   # nested parentheses
    assert page.page_errors == []


def test_report_shows_every_reference_line_and_a_clickable_full_details_note(page):
    page.evaluate(_SETUP, {"wiz": WIZ})
    res = page.evaluate("""async () => {
      const { buildReportHtml } = await import('/static/js/src/findings.js');
      const doc = new DOMParser().parseFromString(buildReportHtml({}), 'text/html');
      const card = doc.querySelector('.finding-card');
      const lis = [...card.querySelectorAll('.detail-box li')].map(li => li.textContent);
      return {
        lis, links: [...card.querySelectorAll('a.finding-link')].map(a => ({href: a.getAttribute('href'), target: a.getAttribute('target'), rel: a.getAttribute('rel'), dir: a.getAttribute('dir')})),
        old: card.textContent.includes('להתחבר ל WIZ'),
        desc: card.querySelector('.finding-section-title + p').innerHTML,
        xss: card.innerHTML.includes('<script>')
      };
    }""")
    assert [l for l in res["lis"] if l.startswith("Reference:")] == ["Reference: https://docs.example/advisory", "Reference: " + WIZ]   # were hidden by the cap
    assert res["lis"][-1].startswith("Reference: ")                                                   # still last
    assert any(l.startswith("... ועוד 3 פריטים נוספים (לפירוט המלא: https://app.wiz.io/") for l in res["lis"])
    assert res["old"] is False
    hrefs = [a["href"] for a in res["links"]]
    assert WIZ in hrefs and "https://docs.example/advisory" in hrefs and "https://app.wiz.io/boards/threat-center/a1" in hrefs
    assert all(a["target"] is None and a["rel"] is None for a in res["links"])                       # report mode: plain links
    assert 'dir="ltr"' in res["desc"] and "(https://app.wiz.io/boards" not in res["desc"]            # no "text (url)" duplicate
    assert res["xss"] is False
    assert page.page_errors == []


def test_template_dropdown_adds_the_reference_to_the_technical_textarea_and_keeps_every_line(page):
    res = page.evaluate("""() => {
      const sel = document.getElementById('f-template');
      const idx = [...sel.options].findIndex(o => o.textContent.includes('Internet-facing container using image affected by'));
      document.getElementById('f-title').value = 'Internet-facing container using image affected by Broccoli2Shell and validated in runtime';
      document.getElementById('f-technical').value = 'Entity: api\\nType: Deployment\\nRule: x\\nReference: https://app.wiz.io/findings/x#abc';
      document.getElementById('f-description').value = 'See our [Threat Center Advisory](https://app.wiz.io/boards/threat-center/wiz-adv-1) for more.';
      sel.value = String(sel.options[idx].value);
      sel.dispatchEvent(new Event('change'));
      return { desc: document.getElementById('f-description').value, tech: document.getElementById('f-technical').value };
    }""")
    assert "http" not in res["desc"]
    assert res["tech"].split("\n") == ["Entity: api", "Type: Deployment", "Rule: x", "Reference: https://app.wiz.io/boards/threat-center/wiz-adv-1",
                                       "Reference: https://www.wiz.io/blog/cve-2026-111497-brotli-rce-node-js", "Reference: https://app.wiz.io/findings/x#abc"]
    assert page.page_errors == []
