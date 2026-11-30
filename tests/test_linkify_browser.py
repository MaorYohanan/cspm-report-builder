"""Clickable links, real browser (review round 3): the findings detail pane, the HTML / PDF report and the
finding-form template dropdown (Reference lines are merged into the technical textarea).

Runs the real page in Playwright (Microsoft Edge) against a temporary COPY of the app on PORT 8765 with a brand-new
DB inside the temp copy (never instance/app.db, never port 8080). Fixtures come from tests/test_bl24_browser.py.
"""
from __future__ import annotations

import pytest

from tests.test_bl24_browser import server, page  # noqa: F401  (fixtures)
from tests.test_linkify import POINTER, category_mocks, url_violations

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
        out[tab] = [...body.querySelectorAll('a')].map(a => ({href: a.getAttribute('href'), title: a.getAttribute('title'), text: a.textContent, target: a.target, rel: a.rel, dir: a.dir}));
        out[tab + '_text'] = body.textContent;
      }
      out.xss = window.__xss || 0;
      out.scripts = document.querySelectorAll('#findings-detail-body script').length;
      return out;
    }""")
    tech = res["technical"]
    assert [a["href"] for a in tech] == ["https://docs.example/advisory", WIZ]
    assert [a["text"] for a in tech] == ["docs.example", "פתיחה ב-Wiz"]                       # round 7: a NAME as the link text (UI language he)
    assert [a["title"] for a in tech] == [a["href"] for a in tech]                             # title = the full URL
    assert all(a["target"] == "_blank" and "noopener" in a["rel"] for a in tech) and [a["dir"] for a in tech] == ["ltr", "rtl"]
    assert "http" not in res["technical_text"]                                                 # no URL text is visible
    desc = res["description"]
    assert [(a["href"], a["text"]) for a in desc] == [("https://app.wiz.io/boards/threat-center/a1", "Advisory"), ("https://docs.example/x", "docs.example")]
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
        lis, links: [...card.querySelectorAll('a.finding-link')].map(a => ({href: a.getAttribute('href'), title: a.getAttribute('title'), target: a.getAttribute('target'), rel: a.getAttribute('rel'), dir: a.getAttribute('dir')})),
        old: card.textContent.includes('להתחבר ל WIZ'),
        desc: card.querySelector('.finding-section-title + p').innerHTML,
        xss: card.innerHTML.includes('<script>')
      };
    }""")
    assert [l for l in res["lis"] if l.startswith("Reference:")] == ["Reference: docs.example", "Reference: פתיחה ב-Wiz"]   # were hidden by the cap
    assert res["lis"][-1].startswith("Reference: ")                                                   # still last
    # the cap note only POINTS to the Reference lines (the URL is printed once, in the Reference line)
    assert [l for l in res["lis"] if "פריטים נוספים" in l] == ["... ועוד 3 פריטים נוספים (לפירוט המלא: ראו שורת Reference)"]
    assert res["old"] is False
    hrefs = [a["href"] for a in res["links"]]
    assert WIZ in hrefs and "https://docs.example/advisory" in hrefs and "https://app.wiz.io/boards/threat-center/a1" in hrefs
    assert all(a["target"] is None and a["rel"] is None for a in res["links"])                       # report mode: plain links
    assert all(a["title"] == a["href"] for a in res["links"])                                         # none of these URLs has userinfo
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


def test_every_category_prints_each_url_once_per_card_in_the_report_and_the_detail_pane(page):
    """The real buildReportHtml (category mode and severity mode; its output is also what the HTML download and the PDF render use)
    over mock findings of EVERY category (capped resource list + Reference, >12 lines, both, no Reference, markdown links, the SECR
    40-id Reference), after template-added Reference lines were applied twice. One finding card never prints a URL twice: the rule
    is in tests/test_linkify.py::url_violations. The detail pane (raw lists) is checked per tab with the same rule."""
    mocks = category_mocks()
    res = page.evaluate("""async (mocks) => {
      const { state } = await import('/static/js/src/state.js');
      const f = await import('/static/js/src/findings.js');
      const { applyPlan } = await import('/static/js/src/apply-templates.js');
      state.findings.length = 0;
      mocks.forEach(m => state.findings.push(m));
      // template-added Reference lines (technicalAdd), applied TWICE, one of them equal to the finding's own Reference line
      const plan = state.findings.filter(m => m.technical.some(l => l.startsWith('Reference:'))).map(m => ({finding: m, fields: {
        description: m.description, impact: m.impact, recs: m.recs.join('\\n'),
        technicalAdd: ['Reference: https://docs.example/tpl-' + m.id, m.technical.filter(l => l.startsWith('Reference:')).pop()]}}));
      applyPlan(plan); applyPlan(plan);
      f.renderFindingsTable();
      const cards = h => [...new DOMParser().parseFromString(h, 'text/html').querySelectorAll('.finding-card')]
        .map(c => ({id: c.querySelector('.finding-id').textContent.split(':').pop().trim(), html: c.outerHTML, text: c.textContent}));
      const out = {category: cards(f.buildReportHtml({})), severity: cards(f.buildReportHtml({severitySort: true})), detail: [], tpl: {}};
      state.findings.forEach(m => { out.tpl[m.id] = m.technical.filter(l => l.includes('/tpl-')).length; });
      state.findings.forEach((m, i) => {
        state.selectedFindingIndex = i;
        for (const tab of ['description', 'impact', 'technical', 'recs']) {
          state.activeDetailTab = tab;
          f.renderDetailTab();
          out.detail.push({id: m.id, tab, html: document.getElementById('findings-detail-body').innerHTML});
        }
      });
      return out;
    }""", mocks)
    ids = [m["id"] for m in mocks]
    for mode in ("category", "severity"):
        cards = res[mode]
        assert sorted(c["id"] for c in cards) == sorted(ids)                                   # every mock rendered as one card
        for c in cards:
            assert url_violations(c["html"]) == [], (mode, c["id"], url_violations(c["html"]))
            m = next(x for x in mocks if x["id"] == c["id"])
            has_ref = any(t.startswith("Reference:") for t in m["technical"])
            if has_ref and not c["id"].endswith("40IDS"):
                assert "(לפירוט המלא: ראו שורת Reference)" in c["text"], c["id"]            # the note points to the Reference line
            if has_ref:
                assert "להתחבר ל WIZ" not in c["text"], c["id"]
            else:
                assert "(לפירוט המלא יש להתחבר ל WIZ)" in c["text"], c["id"]
    assert set(res["tpl"].values()) <= {0, 1} and sum(res["tpl"].values()) == sum(1 for m in mocks if any(t.startswith("Reference:") for t in m["technical"]))
    for d in res["detail"]:
        assert url_violations(d["html"]) == [], (d["id"], d["tab"], url_violations(d["html"]))
    assert page.page_errors == []


def test_named_links_wrap_and_the_pointer_note_is_nowrap_in_print(page):
    """Print CSS liveness (round 7, getComputedStyle in print emulation, CLEAN_PRINT_CSS injected as the PDF service does): the pointer note
    "(לפירוט המלא: ראו שורת Reference)" is white-space:nowrap, a link may wrap anywhere (a very long hostname must not overflow) and is not nowrap,
    the long-ref class of round 6 is gone and every report <li> keeps break-inside:avoid."""
    from backend.services.pdf_service import PDFService
    long_host = "a" * 90 + "." + "b" * 90 + ".example"
    page.evaluate(_SETUP, {"wiz": WIZ})
    html = page.evaluate("""async (longHost) => {
      const { state } = await import('/static/js/src/state.js');
      const { buildReportHtml } = await import('/static/js/src/findings.js');
      state.findings[0].technical.push('Reference: https://' + longHost + '/x');
      return buildReportHtml({});
    }""", long_host)
    assert "long-ref" not in html
    pg = page.context.new_page()
    try:
        pg.set_content(html)
        pg.emulate_media(media="print")
        pg.add_style_tag(content=PDFService.CLEAN_PRINT_CSS)
        res = pg.evaluate("""() => {
          const cs = el => getComputedStyle(el);
          const card = document.querySelector('.finding-card');
          const note = [...card.querySelectorAll('.detail-box li.muted span')][0];
          const links = [...card.querySelectorAll('a.finding-link')];
          const long = links.find(a => a.textContent.includes('bbbb'));
          return {
            note: note ? {ws: cs(note).whiteSpace, text: note.textContent} : null,
            links: [...new Set(links.map(a => cs(a).whiteSpace))], wrap: [...new Set(links.map(a => cs(a).overflowWrap))],
            longFits: long ? long.getBoundingClientRect().right <= card.getBoundingClientRect().right + 1 : null,
            lis: [...new Set([...card.querySelectorAll('li')].map(li => cs(li).breakInside))]
          };
        }""")
    finally:
        pg.close()
    assert res["note"] == {"ws": "nowrap", "text": "(לפירוט המלא: ראו שורת Reference)"}
    assert res["links"] == ["normal"] and res["wrap"] == ["anywhere"] and res["longFits"] is True
    assert res["lis"] == ["avoid"]


def test_hostile_authorities_get_the_generic_label_and_userinfo_is_never_in_an_href(page):
    """Round 7 hardening in the real page (app mode, as the detail pane renders it) and in report mode."""
    bs = chr(92)
    urls = ["https://evil.com.wiz!.io/boards/threat-center", "https://app.w!iz.io/x", "https://evil.com%40app.wiz.io/boards/threat-center",
            "https://app.wiz.io" + bs + "@evil.com"]
    res = page.evaluate("""async (args) => {
      const { linkifyText } = await import('/static/js/src/linkify.js');
      const show = (text, mode, lang) => {
        const d = document.createElement('div');
        d.innerHTML = linkifyText(text, {mode, lang});
        return [...d.querySelectorAll('a')].map(a => ({href: a.getAttribute('href'), title: a.getAttribute('title'), text: a.textContent}));
      };
      const out = {};
      for (const mode of ['app', 'report']) for (const lang of ['he', 'en']) {
        out[mode + lang] = {
          bad: args.urls.map(u => show(u, mode, lang)),
          userinfo: show('https://user:pw@host.example/p?q', mode, lang),
          git: show('https://x-access-token:ghp_abc123@github.com/org/repo.git', mode, lang),
          md: show('[txt](https://u:p@h/x)', mode, lang),
          wiz: show('https://app.wiz.io/x', mode, lang)
        };
      }
      return out;
    }""", {"urls": urls})
    for key, r in res.items():
        generic = "קישור" if key.endswith("he") else "link"
        assert [a[0]["text"] for a in r["bad"]] == [generic] * len(urls), (key, r["bad"])
        assert r["userinfo"] == [{"href": "https://host.example/p?q", "title": "https://host.example/p?q", "text": "host.example"}], key
        assert r["git"] == [{"href": "https://github.com/org/repo.git", "title": "https://github.com/org/repo.git", "text": "github.com"}], key
        assert r["md"] == [{"href": "https://h/x", "title": "https://h/x", "text": "txt"}], key
        assert r["wiz"][0]["text"] == ("פתיחה ב-Wiz" if key.endswith("he") else "Open in Wiz"), key
    assert page.page_errors == []
