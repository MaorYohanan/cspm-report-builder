"""UI upgrade Phase 9 part 2: restyled interactive HTML export.

Backend: Heebo embedded (data: URL, no external request), tiles + expand-all markup.
Browser (Edge, file://, no server): severity tiles filter and stay in sync with the select, tile counts ignore the
severity filter, expand / collapse all, card headers are keyboard buttons with aria-expanded, light + dark contrast,
no horizontal overflow at 360 px. Set PHASE9_SHOTS=<dir> to also save screenshots.
"""
from __future__ import annotations

import os
import re
from pathlib import Path

import pytest

try:
    from playwright.sync_api import sync_playwright
except ImportError:  # pragma: no cover
    sync_playwright = None

ROOT = Path(__file__).resolve().parent.parent


def _render(findings, meta=None) -> str:
    from flask import Flask

    from backend.routes import reports

    app = Flask(__name__, template_folder=str(ROOT / "templates"))
    app.config["TESTING"] = True
    app.register_blueprint(reports.reports_bp)
    r = app.test_client().post("/api/export/html", json={"meta": meta or {"client": "לקוח"}, "findings": findings})
    assert r.status_code == 200
    return r.get_data(as_text=True)


def _f(i, sev, cat, **kw):
    d = {"id": f"F{i}", "title": f"ממצא {i}", "severity": sev, "category": cat,
         "description": f"תיאור {i}", "technical": ["Resource: vm-1"], "recs": ["לתקן"]}
    d.update(kw)
    return d


FINDINGS = [
    _f(1, "critical", "IAM"), _f(2, "high", "IAM"), _f(3, "high", "Network"), _f(4, "medium", "Storage"),
    _f(5, "low", "Network"), _f(6, "info", "IAM"),
    _f(7, "high", "IAM", exception={"active": True, "reason": "אושר"}),
]
META = {"client": "לקוח לדוגמה", "teamName": "צוות ענן", "reportDate": "10/12/2026", "cloud": "Azure",
        "consultant": "יועץ", "reportRisk": "גבוה"}


# ── backend ──────────────────────────────────────────────────────────────────

def test_heebo_is_embedded_and_file_is_self_contained():
    body = _render(FINDINGS, META)
    assert body.count('font-family:"Heebo"') == 2
    assert "data:font/woff2;base64," in body
    # no external fetches: the only http(s) URL allowed is the SVG namespace string
    urls = set(re.findall(r"https?://[^\s\"')]+", body))
    assert urls <= {"http://www.w3.org/2000/svg"}, urls


def test_tiles_and_expand_all_markup():
    body = _render(FINDINGS, META)
    for s in ("critical", "high", "medium", "low", "info"):
        assert f'data-tile="{s}"' in body and f'id="sum-{s}"' in body
    assert 'id="expand-all-btn"' in body


# ── browser ──────────────────────────────────────────────────────────────────

CONTRAST_JS = """
(sel) => {
  const out = [];
  const parse = (c) => c.match(/[\\d.]+/g).map(Number);
  const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  for (const el of document.querySelectorAll(sel)) {
    if (el.offsetParent === null) continue;
    let bgEl = el, bg = null;
    while (bgEl) {
      const cs = getComputedStyle(bgEl);
      if (cs.backgroundImage !== 'none' && bgEl.classList.contains('report-header')) { bg = [11, 60, 93]; break; }
      const p = parse(cs.backgroundColor); if (p.length < 4 || p[3] >= 0.5) { bg = p; break; } bgEl = bgEl.parentElement;  // translucent overlays: measure against what is under them
    }
    const a = lum(parse(getComputedStyle(el).color)), b = lum(bg || [255, 255, 255]);
    out.push([(Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05), el.className || el.id || el.tagName]);
  }
  return out;
}
"""
TEXT_SELECTORS = (".report-title, .report-subtitle, .report-eyebrow, .report-meta-row span, .risk-badge, .summary-total, "
                  ".sev-tile-label, .sev-tile-count, .sev-badge, .exc-badge, .category-chip, .finding-title, .finding-id, "
                  ".cat-chip-btn, .sort-btn, .tool-btn, .result-count, .finding-section-label, .finding-section-text, "
                  ".finding-section li, .exception-block, .report-footer, .filter-group-label")


@pytest.fixture(scope="module")
def export_file(tmp_path_factory):
    p = tmp_path_factory.mktemp("export") / "report.html"
    p.write_text(_render(FINDINGS, META), encoding="utf-8")
    return p


@pytest.fixture(scope="module")
def browser():
    if sync_playwright is None:
        pytest.skip("playwright not installed")
    with sync_playwright() as pw:
        try:
            b = pw.chromium.launch(channel="msedge")
        except Exception as e:  # pragma: no cover
            pytest.skip(f"msedge unavailable: {e}")
        yield b
        b.close()


def _open(browser, export_file, scheme="light", width=1280):
    ctx = browser.new_context(viewport={"width": width, "height": 900}, color_scheme=scheme)
    page = ctx.new_page()
    errors: list[str] = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.on("request", lambda r: errors.append("external request " + r.url) if not r.url.startswith(("file:", "data:")) else None)
    page.goto(export_file.as_uri())
    page.evaluate("document.fonts.ready")
    return ctx, page, errors


def _visible(page):
    return page.locator("#findings-list [data-sev]").evaluate_all(
        "els => els.filter(e => getComputedStyle(e).display !== 'none').map(e => e.dataset.sev)")


def test_tiles_filter_and_sync_with_select(browser, export_file):
    ctx, page, errors = _open(browser, export_file)
    assert page.inner_text("#sum-high") == "2"  # the excepted high is not counted
    page.click('.sev-tile[data-tile="high"]')
    assert _visible(page) == ["high", "high"]
    assert page.input_value("#severity-select") == "high"
    assert page.get_attribute('.sev-tile[data-tile="high"]', "aria-pressed") == "true"
    # tile counts ignore the severity filter (they show what each tile would select)
    assert page.inner_text("#sum-critical") == "1"
    page.click('.sev-tile[data-tile="high"]')  # second click clears
    assert page.input_value("#severity-select") == ""
    assert len(_visible(page)) == 6
    # the select drives the tiles too
    page.select_option("#severity-select", "low")
    assert page.get_attribute('.sev-tile[data-tile="low"]', "aria-pressed") == "true"
    assert page.get_attribute('.sev-tile[data-tile="high"]', "aria-pressed") == "false"
    assert not errors, errors
    ctx.close()


def test_expand_collapse_all_and_keyboard(browser, export_file):
    ctx, page, errors = _open(browser, export_file)
    btn = page.locator("#expand-all-btn")
    assert btn.inner_text() == "פתח הכל"
    btn.click()
    assert page.locator(".finding-card.expanded").count() == 6
    assert btn.inner_text() == "סגור הכל"
    btn.click()
    assert page.locator(".finding-card.expanded").count() == 0
    # card header is a button: Enter and Space toggle it and aria-expanded follows
    header = page.locator(".finding-card-header").first
    header.focus()
    page.keyboard.press("Enter")
    assert header.get_attribute("aria-expanded") == "true"
    body_id = header.get_attribute("aria-controls")
    assert page.locator(f"#{body_id}").is_visible()
    page.keyboard.press(" ")
    assert header.get_attribute("aria-expanded") == "false"
    # the focus ring is drawn inside the card (the card clips overflow)
    assert page.evaluate("getComputedStyle(document.activeElement).outlineStyle") == "solid"
    assert page.evaluate("parseFloat(getComputedStyle(document.activeElement).outlineOffset)") < 0
    assert btn.get_attribute("aria-pressed") is None  # label-only toggle (no double meaning for screen readers)
    assert not errors, errors
    ctx.close()


@pytest.mark.parametrize("scheme", ["light", "dark"])
@pytest.mark.parametrize("width", [1280, 360])
def test_contrast_layout_and_screens(browser, export_file, scheme, width):
    ctx, page, errors = _open(browser, export_file, scheme, width)
    page.check("#show-excepted-cb")
    page.click("#expand-all-btn")
    assert page.evaluate("document.fonts.check('16px Heebo', 'שלום')")
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1")
    bad = [(round(r, 2), name) for r, name in page.evaluate(CONTRAST_JS, TEXT_SELECTORS) if r < 4.5]
    assert not bad, f"{scheme}/{width}: low contrast {bad[:6]}"
    shots = os.environ.get("PHASE9_SHOTS")
    if shots:
        Path(shots).mkdir(parents=True, exist_ok=True)
        page.click("#expand-all-btn")  # collapsed overview
        page.screenshot(path=str(Path(shots) / f"export-{scheme}-{width}.png"), full_page=True)
        page.locator(".finding-card-header").first.click()
        page.screenshot(path=str(Path(shots) / f"export-{scheme}-{width}-open.png"), full_page=width == 360)
    assert not errors, errors
    ctx.close()


def test_print_uses_light_colours_even_in_dark_mode(browser, export_file):
    ctx, page, errors = _open(browser, export_file, "dark")
    assert page.evaluate("getComputedStyle(document.body).color") != "rgb(17, 24, 39)"  # dark on screen
    page.emulate_media(media="print", color_scheme="dark")
    assert page.evaluate("getComputedStyle(document.body).color") == "rgb(17, 24, 39)"  # light tokens in print
    assert page.inner_text(".summary-total").startswith("6 ")  # real space between count and label
    assert not errors, errors
    ctx.close()
