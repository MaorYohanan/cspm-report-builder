"""Clickable links in read-only finding text (static/js/src/linkify.js) and the report's technical-details list
(static/js/src/report-technical.js). Both are pure ES modules, run here in Node (review round 3, points 3b and 4).
"""
from __future__ import annotations

import json
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

import pytest

SRC = Path(__file__).resolve().parent.parent / "static" / "js" / "src"
pytestmark = pytest.mark.skipif(shutil.which("node") is None, reason="node not installed")

HEAD = (f"import {{ linkifyText as L, findUrls, normalizeUrl }} from {json.dumps((SRC / 'linkify.js').as_uri())};"
        f"import * as rt from {json.dumps((SRC / 'report-technical.js').as_uri())};")


def node(body: str):
    with tempfile.TemporaryDirectory() as d:
        f = Path(d) / "run.mjs"
        f.write_text(HEAD + body, encoding="utf-8")
        r = subprocess.run(["node", str(f)], capture_output=True, text=True, check=True, timeout=60, encoding="utf-8")
    return json.loads(r.stdout)


def linkify(text: str, mode: str = "app") -> str:
    return node(f"console.log(JSON.stringify(L({json.dumps(text)}, {{mode: {json.dumps(mode)}}})));")


def anchors(html: str) -> list:
    """[(href, inner html)] of every <a> in the output."""
    return re.findall(r'<a [^>]*href="([^"]*)"[^>]*>(.*?)</a>', html)


WIZ = ("https://app.wiz.io/findings/configuration-findings/cloud#%7E%28filters%7E%28status%7E%28equals%7E%28%7E%27OPEN%29%29%7Erule%7E%28equals%7E%28%7E%27b195549b"
       "-73f6%29%29%7EcloudAccount%7E%28equals%7E%28%7E%27a918dd49%29%29%29%29")


# ── safety ─────────────────────────────────────────────────────────────────────

def test_script_injection_is_escaped_not_executed():
    h = linkify('<script>alert(1)</script> <img src=x onerror=alert(1)> https://a.example/x')
    assert "<script" not in h and "<img" not in h
    assert "&lt;script&gt;alert(1)&lt;/script&gt;" in h
    assert anchors(h) == [("https://a.example/x", "https://a.example/x")]


def test_markup_inside_a_url_or_link_text_cannot_break_out():
    h = linkify('[<b>x</b>](https://a.example/p?q="><script>alert(1)</script>)')
    assert "<script" not in h and "<b>" not in h
    h2 = linkify("https://a.example/x<script>alert(1)</script>")
    assert "<script" not in h2 and anchors(h2) == [("https://a.example/x", "https://a.example/x")]


def test_quotes_in_urls_are_escaped_in_the_attribute_and_the_text():
    h = linkify("[t](https://a.example/p?x='y'&z=\"w\") https://b.example/it's")
    assert 'href="https://a.example/p?x=&#39;y&#39;&amp;z=&quot;w&quot;"' in h
    assert 'href="https://b.example/it&#39;s"' in h
    assert not re.search(r'href="[^"]*"[^>]*"[^>]*onmouseover', h)
    # a double quote ends a bare URL: it cannot start a new attribute
    h3 = linkify('https://a.example/"onmouseover="alert(1)')
    assert anchors(h3) == [("https://a.example/", "https://a.example/")] and "onmouseover=&quot;" in h3


@pytest.mark.parametrize("text", [
    "javascript:alert(1)", "[click](javascript:alert(1))", "[click](JaVaScRiPt:alert(1))", "JaVaScRiPt:alert(1)",
    "[x](data:text/html;base64,PHNjcmlwdD4=)", "data:text/html,<script>alert(1)</script>", "[x](vbscript:msgbox)",
    "[x](&#106;avascript:alert(1))", "&#106;avascript:alert(1)", "&#x6A;avascript&colon;alert(1)",
    "[x](ftp://a.example/f)", "[x](//a.example/x)", "[x](/relative)", "file:///etc/passwd",
])
def test_only_http_and_https_become_links(text):
    h = linkify(text)
    assert "<a " not in h, h
    assert "&amp;#" not in h or "&#106;" in text or "&#x6A;" in text      # entities are shown as typed, never decoded


def test_scheme_check_is_case_insensitive_for_http_only():
    assert anchors(linkify("HTTPS://A.EXAMPLE/x and Http://b.example/y")) == [("HTTPS://A.EXAMPLE/x", "HTTPS://A.EXAMPLE/x"), ("Http://b.example/y", "Http://b.example/y")]
    assert "<a " not in linkify("xhttps://a.example")          # inside a word
    assert "<a " not in linkify("https:// nothing") and "<a " not in linkify("https://")


# ── markdown ───────────────────────────────────────────────────────────────────

def test_markdown_link_becomes_an_anchor_with_its_text_and_no_duplicate_url():
    h = linkify("ראו [Threat Center Advisory](https://app.wiz.io/boards/threat-center/x) לפרטים")
    assert anchors(h) == [("https://app.wiz.io/boards/threat-center/x", "Threat Center Advisory")]
    assert h.count("https://app.wiz.io/boards/threat-center/x") == 1               # no "text (url)"
    assert h.startswith("ראו <a ") and h.endswith("</a> לפרטים")
    assert anchors(linkify("[](https://a.example)")) == [("https://a.example", "https://a.example")]      # empty text -> the URL


def test_markdown_with_nested_parentheses():
    h = linkify("[Wiki](https://en.wikipedia.org/wiki/Foo_(bar)) is here (see [x](https://a.example/p(q)r)).")
    assert anchors(h) == [("https://en.wikipedia.org/wiki/Foo_(bar)", "Wiki"), ("https://a.example/p(q)r", "x")]
    assert h.endswith(" is here (see " + anchors_html(h, 1) + ").")
    assert "<a " not in linkify("[x](http://")                                  # nothing after the scheme
    # a link whose target has a space is not markdown: the bare URL is still linked, the brackets stay as text
    assert anchors(linkify("[x](https://a.example/x y)")) == [("https://a.example/x", "https://a.example/x")]


def anchors_html(h: str, i: int) -> str:
    return re.findall(r"<a [^>]*>.*?</a>", h)[i]


def test_markdown_link_text_is_plain_hebrew_or_latin_with_a_direction():
    assert 'dir="rtl"' in re.findall(r"<a [^>]*>", linkify("[פגיעות](https://a.example)"))[0]
    assert 'dir="ltr"' in re.findall(r"<a [^>]*>", linkify("[Wiz](https://a.example)"))[0]


# ── trailing punctuation ───────────────────────────────────────────────────────

@pytest.mark.parametrize("text,url", [
    ("see https://a.example/x.", "https://a.example/x"),
    ("see https://a.example/x, then", "https://a.example/x"),
    ("see https://a.example/x; then", "https://a.example/x"),
    ("https://a.example/x: next", "https://a.example/x"),
    ("wow https://a.example/x!", "https://a.example/x"),
    ("really https://a.example/x?", "https://a.example/x"),
    ("(https://a.example/x)", "https://a.example/x"),
    ("(see https://a.example/x).", "https://a.example/x"),
    ("[https://a.example/x]", "https://a.example/x"),
    ("**https://a.example/x**", "https://a.example/x"),
    ("https://a.example/x?a=1.", "https://a.example/x?a=1"),
    ("https://a.example/x...", "https://a.example/x"),
    ("https://a.example/Foo_(bar)", "https://a.example/Foo_(bar)"),               # balanced: the ")" belongs to the URL
    ("(https://a.example/Foo_(bar)).", "https://a.example/Foo_(bar)"),
    ("https://a.example/x%28y%29.", "https://a.example/x%28y%29"),                 # percent-encoded parentheses are kept, the dot is not
    ("https://a.example/a_b-c~d/e.html#frag", "https://a.example/a_b-c~d/e.html#frag"),
])
def test_trailing_punctuation_is_not_part_of_the_url(text, url):
    h = linkify(text)
    assert [a[0] for a in anchors(h)] == [url], h
    assert [a[1] for a in anchors(h)] == [url]                                      # the link text is the real, full URL


def test_hebrew_text_next_to_a_url():
    h = linkify("הקישור:https://a.example/x/הלאה וגם (https://b.example/y), ובסוף https://c.example/z.")
    assert [a[0] for a in anchors(h)] == ["https://a.example/x/", "https://b.example/y", "https://c.example/z"]
    assert "</a>הלאה" in h and h.startswith("הקישור:<a ")                           # Hebrew is not swallowed into the URL
    assert findUrls_py("שורה: https://a.example/x‏") == ["https://a.example/x"]  # an RTL mark ends it too


def findUrls_py(text: str) -> list:
    return node(f"console.log(JSON.stringify(findUrls({json.dumps(text)})));")


# ── long Wiz URLs ──────────────────────────────────────────────────────────────

def test_long_wiz_fragment_url_with_percent_encoded_tilde_and_parens_stays_intact():
    line = "Reference: " + WIZ
    h = linkify(line)
    assert anchors(h) == [(WIZ, WIZ)]                                               # href and visible text are the whole URL
    assert h.startswith("Reference: <a ")
    assert "%7E" in h and "%28" in h and "%27" in h
    assert anchors(linkify(f"(ראו {WIZ}).")) == [(WIZ, WIZ)]
    assert anchors(linkify(f"[Wiz]({WIZ})")) == [(WIZ, "Wiz")]
    full = "https://app.wiz.io/findings/vulnerability-findings?filters=%7B%22severity%22%3A%7B%22equals%22%3A%5B%22HIGH%22%5D%7D%7D&groupBy=%5B%22VULNERABLE_ASSET%22%5D"
    assert anchors(linkify("Reference: " + full)) == [(full.replace("&", "&amp;"), full.replace("&", "&amp;"))]


# ── modes and direction ────────────────────────────────────────────────────────

def test_app_mode_opens_a_new_tab_safely_and_report_mode_is_a_plain_link():
    app = linkify("https://a.example/x", "app")
    rep = linkify("https://a.example/x", "report")
    assert 'target="_blank"' in app and 'rel="noopener noreferrer"' in app
    assert "target" not in rep and "rel=" not in rep and '<a class="finding-link" href="https://a.example/x"' in rep
    assert linkify("https://a.example/x") == app                                    # app is the default
    for h in (app, rep):
        assert 'dir="ltr"' in h and "unicode-bidi:isolate" in h and 'class="finding-link"' in h


def test_text_without_links_is_just_escaped_and_keeps_its_newlines():
    assert linkify("a < b & c\nשורה 2") == "a &lt; b &amp; c\nשורה 2"
    assert node("console.log(JSON.stringify([L(null), L(undefined), L(''), L(5)]));") == ["", "", "", "5"]


def test_find_urls_and_normalize_url():
    assert node("console.log(JSON.stringify(findUrls('a https://x.example/a). [b](https://y.example/b(c)) HTTP://Z.example/')));") == \
        ["https://x.example/a", "https://y.example/b(c)", "HTTP://Z.example/"]
    assert node("console.log(JSON.stringify([normalizeUrl('HTTPS://A.Example/x/'), normalizeUrl('https://a.example/x'), normalizeUrl('https://a.example')]));") == \
        ["https://a.example/x", "https://a.example/x", "https://a.example"]


# ── performance: linear, not quadratic, in the number of URLs and in the trailing-bracket run ─────────────────────

def _timed_ms(expr_js: str) -> float:
    return node(f"const t = performance.now(); {expr_js}; console.log(JSON.stringify(performance.now() - t));")


def test_linkify_is_linear_for_many_urls_and_for_a_long_trailing_bracket_run():
    """Before the fix: 5000 URLs took 3-9 s and one URL + 20000 ")" took 3 s. Threshold is generous (the fix runs in tens of ms)."""
    many = _timed_ms("L(Array.from({length: 5000}, (_, i) => 'see https://a.example/p' + i + ' ok').join('\\n'))")
    parens = _timed_ms("L('https://a.example/x' + ')'.repeat(20000))")
    hostile = _timed_ms("L('http://-'.repeat(5000) + '[x](https://a'.repeat(2000))")          # invalid starts / unclosed markdown
    assert many < 1500 and parens < 1500 and hostile < 1500, (many, parens, hostile)
    # a markdown target may hold quotes / Hebrew / backticks / < > (it ends only at white space or the balancing ")"):
    # '[x](https://a"' x4000 has no ")" at all and used to be re-scanned to the end of the text from every "[" (~3.5 s)
    for sep in ('"', "א", "`", "<", ">"):
        ms = _timed_ms("L(('[x](https://a' + %s).repeat(4000))" % json.dumps(sep))
        assert ms < 1500, (sep, ms)


def test_linkify_large_inputs_give_the_same_output_as_small_ones():
    html = node("console.log(JSON.stringify(L(Array.from({length: 3}, (_, i) => 'see https://a.example/p' + i + ' ok').join('\\n'), {mode: 'report'})));")
    assert html == "\n".join(
        f'see <a class="finding-link" href="https://a.example/p{i}" dir="ltr" style="unicode-bidi:isolate">https://a.example/p{i}</a> ok'
        for i in range(3))
    # a long run of ")" after a URL: the URL keeps only its own balanced parentheses, the rest is plain text
    big = node("console.log(JSON.stringify(L('https://a.example/f(x)' + ')'.repeat(2000), {mode: 'report'})));")
    assert anchors(big) == [("https://a.example/f(x)", "https://a.example/f(x)")] and big.endswith("</a>" + ")" * 2000)
    assert node("console.log(JSON.stringify(findUrls(Array(3).fill('x https://a.example/(a(b))))').join(' '))));") == ["https://a.example/(a(b))"] * 3


# ── report: technical details (cap, Reference line, "full details" note) ───────────────────────────────────────────

def tech_html(items: list) -> str:
    body = ("console.log(JSON.stringify(rt.technicalListHtml(%s, {strip: s => s.replace(/\\*\\*([^*]+)\\*\\*/g, '$1'), liDir: () => '', empty: 'EMPTY'})));"
            % json.dumps(items))
    return node(body)


def lis(html: str) -> list:
    return re.findall(r"<li[^>]*>(.*?)</li>", html)


def test_reference_line_is_never_cut_by_the_twelve_item_cap():
    items = [f"Item {i}" for i in range(1, 16)] + [f"Reference: {WIZ}"]                # 16 items, the Reference is item 16
    h = tech_html(items)
    rows = lis(h)
    assert [r for r in rows if r.startswith("Item ")] == [f"Item {i}" for i in range(1, 13)]   # first 12 others
    assert any(r.startswith("Reference: <a ") and WIZ in r for r in rows)                  # the Reference line is rendered (it was hidden before)
    assert rows[-1].startswith("Reference: ")                                              # and it is still the LAST line
    note = [r for r in rows if "פריטים נוספים" in r][0]
    assert "ועוד 3 פריטים נוספים (לפירוט המלא: <a " in note and WIZ in note                  # note shows the clickable URL
    assert "להתחבר ל WIZ" not in h


def test_two_reference_lines_both_render_and_the_note_prefers_the_wiz_portal_link():
    items = [f"Item {i}" for i in range(14)] + ["Reference: https://docs.example/advisory", f"Reference: {WIZ}"]
    rows = lis(tech_html(items))
    assert [r.split(" ")[0] for r in rows[-2:]] == ["Reference:", "Reference:"] and "docs.example" in rows[-2] and WIZ in rows[-1]
    assert WIZ in [r for r in rows if "פריטים נוספים" in r][0]
    only_other = lis(tech_html([f"Item {i}" for i in range(14)] + ["Reference: https://a.example/1", "Reference: https://b.example/2"]))
    assert "https://b.example/2" in [r for r in only_other if "פריטים נוספים" in r][0]      # no Wiz link: the last Reference URL


def test_old_wording_only_when_the_finding_has_no_reference_url():
    h = tech_html([f"Item {i}" for i in range(14)])
    assert "ועוד 2 פריטים נוספים (לפירוט המלא יש להתחבר ל WIZ)" in h and "<a " not in h
    h2 = tech_html([f"Item {i}" for i in range(14)] + ["Reference: not a url"])
    assert "להתחבר ל WIZ" in h2


def test_few_items_and_empty():
    assert lis(tech_html(["A: 1", "Reference: https://a.example/x"])) == ["A: 1", 'Reference: <a class="finding-link" href="https://a.example/x" dir="ltr" style="unicode-bidi:isolate">https://a.example/x</a>']
    assert tech_html([]) == "EMPTY"


def test_long_resource_blob_is_cut_at_a_name_boundary_and_keeps_its_own_more_suffix():
    names = [f"registry.example/team/image-{i:03d}@abcdef{i:02d}" for i in range(12)]            # > 300 chars
    line = "Affected Resources: " + ", ".join(names) + " ועוד 7..."
    assert len(line) > 300
    h = tech_html([line, f"Reference: {WIZ}"])
    row = lis(h)[0]
    shown = re.findall(r"image-(\d{3})", row)
    assert shown and shown == [f"{i:03d}" for i in range(len(shown))] and len(shown) < 12       # whole names only, no partial name
    hidden = 12 - len(shown)
    assert f"ועוד {hidden + 7}... (לפירוט המלא: <a " in row and WIZ in row                       # hidden names + the item's own "ועוד 7"
    assert "להתחבר ל WIZ" not in h
    # without a Reference URL: the old wording, same counts
    assert f"ועוד {hidden + 7}... (לפירוט המלא יש להתחבר ל WIZ)" in lis(tech_html([line]))[0]


def test_an_item_with_a_url_is_never_cut_and_a_cut_never_lands_inside_a_url():
    url = "https://app.wiz.io/findings/x?filters=" + "%7B" * 120
    item = "Note: " + ", ".join(["name-%d" % i for i in range(40)]) + ", see " + url
    assert len(item) > 300
    row = lis(tech_html([item]))[0]
    assert anchors(row) == [(url, url)] and "ועוד" not in row                                   # exempt: whole item, whole URL
    for s in re.findall(r'href="([^"]*)"', tech_html(["Affected Resources: " + ", ".join("n%d" % i for i in range(200)), f"Reference: {WIZ}"])):
        assert s == WIZ


def test_markdown_is_stripped_but_links_survive_in_the_technical_list():
    row = lis(tech_html(["Rule Detail: **part** of [PSS](https://kubernetes.io/docs/concepts/security/pod-security-standards)."]))[0]
    assert row.startswith("Rule Detail: part of <a ") and anchors(row)[0][1] == "PSS" and row.endswith("</a>.")


def test_wiz_portal_link_with_a_project_prefix_is_also_the_preferred_details_link():
    proj = "https://app.wiz.io/p/aws-prod-m-cgov-mygov/findings/vulnerability-findings?filters=%7B%7D"
    rows = lis(tech_html([f"Item {i}" for i in range(14)] + ["Reference: https://docs.example/a", f"Reference: {proj}", "Reference: https://docs.example/z"]))
    assert proj in [r for r in rows if "פריטים נוספים" in r][0].replace("&amp;", "&")
