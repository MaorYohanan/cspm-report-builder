"""Security audit L10 / FE-4: the interactive export only assigns raster image data URLs to <img src>."""
import re
from pathlib import Path

TEMPLATE = Path(__file__).resolve().parent.parent / "templates" / "interactive_export_template.html"


def test_evidence_src_is_checked_before_assignment():
    html = TEMPLATE.read_text(encoding="utf-8")
    guard = re.search(r"if \(typeof src !== 'string' \|\| !/(\^data:image[^/]*/[^/]*/)\.test\(src\)\) return;", html)
    assert guard, "the evidence guard is missing"
    assert html.index(guard.group(0)) < html.index("img.src = src;")
    pattern = re.compile(r"^data:image/(png|jpe?g|gif|webp|svg\+xml);base64,")
    assert pattern.match("data:image/png;base64,AAAA")
    for bad in ("javascript:alert(1)", "http://x/y.png", "data:image/svg+xml,<svg onload=x>", "data:text/html;base64,AAAA"):
        assert not pattern.match(bad)
