"""Screenshot helper for design explorations (msedge channel, as in the rest of the project).

Usage: python shoot.py <html-file> <out-png> [width] [height] [fullpage 0|1]
"""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

html = Path(sys.argv[1]).resolve()
out = Path(sys.argv[2]).resolve()
w = int(sys.argv[3]) if len(sys.argv) > 3 else 1600
h = int(sys.argv[4]) if len(sys.argv) > 4 else 1000
full = (sys.argv[5] == "1") if len(sys.argv) > 5 else False

out.parent.mkdir(parents=True, exist_ok=True)
with sync_playwright() as p:
    b = p.chromium.launch(channel="msedge")
    pg = b.new_page(viewport={"width": w, "height": h})
    pg.goto(html.as_uri())
    pg.wait_for_load_state("networkidle")
    pg.evaluate("document.fonts.ready")
    pg.wait_for_timeout(250)
    pg.screenshot(path=str(out), full_page=full)
    b.close()
print("wrote", out)
