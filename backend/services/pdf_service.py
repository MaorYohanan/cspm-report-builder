"""
PDF Service - Handles PDF and HTML rendering for CSPM reports.

This service encapsulates the PDF generation logic using Playwright,
including header/footer templates and page splitting for long findings.

⚠️  CRITICAL — DO NOT CHANGE THESE VALUES WITHOUT UNDERSTANDING WHY:

  - page.pdf margin.top=30mm    → matches header HTML height (~14mm) plus gap
  - page.pdf margin.bottom=20mm → matches footer height plus gap
  - page.pdf margin.left/right=10mm → max content width (10mm, not 15mm)
  - MAX_PAGE_CARD_HEIGHT_PX=908 → early-return guard (card.offsetHeight, border-box)
                                   The 2px border-top on .page-section is set by the inline
                                   <style> emitted by buildReportHtml() at findings.js:2744.
                                   CLEAN_PRINT_CSS does not set border-top on .page-section.
                                   assets/report.css is NOT in the render path — the backend
                                   never passes report_template.html to render_template(), so
                                   that file (and assets/report.css it links) are dead code.
                                   Derivation with 2px border: 933.54px printable (A4 297mm − 50mm margins × 96/25.4)
                                               − 2.00px border-top  (findings.js:2744 inline <style>)
                                               − 15.12px padding-top (4mm × 96/25.4)
                                               − 5.00px safety margin
                                               = 911.42px → floor → 911
                                   ⚠️  Constant kept at 908 (was 0px over-conservative at 5px border).
                                   Now 3px over-conservative (911 − 908 = 3). Safe: splits slightly
                                   earlier than strictly needed. Do NOT raise without re-measuring.
  - MAX_PACK_HEIGHT_PX=886      → per-chunk packer budget (getBoundingClientRect delta)
                                   Section overhead = 2px border-top + 15.12px padding-top = 17.12px
                                   (border source: findings.js:2744 inline <style>, same as above).
                                   Derivation with 2px border: 933.54px printable
                                               − 17.12px section overhead (2px border + 15.12px padding)
                                               − 22.00px card border+padding
                                               − 5.00px safety margin
                                               = 889.42px → floor → 889
                                   ⚠️  Constant kept at 886 (was 0px over-conservative at 5px border).
                                   Now 3px over-conservative (889 − 886 = 3). Safe: packs chunks
                                   slightly more conservatively. Do NOT raise without re-measuring.
  - page.emulate_media("print") → REQUIRED, without it @media print is ignored
  - .page-section padding-top: 4mm, padding-bottom: 0 in CLEAN_PRINT_CSS

  These two constants measure DIFFERENT things with DIFFERENT methods.
  Do not conflate them — swapping the methods produced the original bug.
  Changing any margin/padding value requires re-deriving both constants.
  Measured 2026-09-14 in print-emulated headless Chromium, viewport 720x900.
"""

from __future__ import annotations

import html
import logging
import os
import re
import subprocess
import tempfile
import threading
import uuid
from pathlib import Path
from typing import Any, Dict

from playwright.sync_api import sync_playwright, Error as PlaywrightError

_log = logging.getLogger(__name__)

# ── Hardening (security audit 2026-12-13: H1 renderer SSRF / file read, M6 render hang) ─────────────────────────────
# Everything below is gated by PDF_HARDENED (default ON). PDF_HARDENED=0 restores the previous code path exactly
# (page.goto(file://...), plain browser.new_page(), no deadline, no concurrency limit). The rendered PDF is identical
# either way for the HTML the app itself builds (verified with frontend/scripts/check-phase7-pdf.py).
#
# H1: the report HTML is built in the browser and POSTed, so it is attacker-controlled. It is served to the page by a
#     route handler from a fixed fake origin (no file:// access, never the disk) WITH a real Content-Security-Policy
#     RESPONSE HEADER (round 2, N1: a header cannot be neutralised by markup the way a <meta> injected after the first
#     `<head` match could be, e.g. inside a comment or <title>). The context aborts every other request except data:,
#     closes every WebSocket (context.route does not cover them), and the dangerous tags are stripped (defense in
#     depth) in a sandboxed Chromium where the host allows it. JavaScript stays enabled in the context only because
#     Playwright's add_style_tag() hangs without it (verified on 1.60); the CSP (script-src 'none') and the tag
#     stripping are what stop page scripts.
# M6: a hard wall-clock deadline (browser killed) and a small concurrency limit so a few slow renders cannot freeze
#     the app's worker threads.

#: Hard limit for one whole render (seconds). The browser is killed when it is exceeded.
RENDER_DEADLINE_S = 90
#: Per-call default Playwright timeout (milliseconds) for navigation / load / locator waits.
PAGE_DEFAULT_TIMEOUT_MS = 30000
#: Maximum number of renders running at once; a caller waits up to SLOT_WAIT_S for a free slot (short on purpose: a
#: saturated renderer answers 503 quickly instead of pinning a worker thread for a minute, round 2 N4).
MAX_CONCURRENT_RENDERS = 2
SLOT_WAIT_S = 5

#: The report is "served" from this origin by a route handler (the `.invalid` TLD never resolves, RFC 2606: even a
#: missed route would reach no real host).
_DOC_URL = "https://pdf.invalid/report.html"

_RENDER_SLOTS = threading.BoundedSemaphore(MAX_CONCURRENT_RENDERS)

#: The document CSP, sent as a response header only (a <meta> injected into the markup can be moved into a comment or <title> by
#: hostile HTML and would also alter the document text, so none is injected): no network, no scripts, no frames, images / fonts only as data: URLs.
_CSP = (
    "default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; "
    "script-src 'none'; frame-src 'none'; connect-src 'none'; object-src 'none'; "
    "base-uri 'none'; form-action 'none'"
)


def _document_headers() -> Dict[str, str]:
    """Response headers of the report document. The CSP is a real header: markup cannot switch it off."""
    return {"Content-Security-Policy": _CSP, "X-Content-Type-Options": "nosniff"}

# Tags that can load or run something (opening and closing tag are both dropped; a linear scan, no backtracking over
# element bodies). The client builder never emits any of them.
_SINGLE_DANGEROUS_RE = re.compile(r"</?(script|iframe|object|embed|applet|frameset|frame|base|link)\b[^>]*>", re.I)
_META_REFRESH_RE = re.compile(r"<meta\b[^>]*http-equiv\s*=\s*[\"']?\s*refresh[^>]*>", re.I)


class PDFBusyError(RuntimeError):
    """No render slot became free in time (the renderer is saturated)."""


class PDFTimeoutError(RuntimeError):
    """The render exceeded the hard deadline and the browser was killed."""


def _hardened() -> bool:
    """PDF_HARDENED (default on); read per call so the switch needs no restart in tests."""
    return os.environ.get("PDF_HARDENED", "1").strip().lower() not in ("0", "false", "no", "off")


def _sandbox_wanted() -> bool:
    return os.environ.get("PDF_CHROMIUM_SANDBOX", "1").strip().lower() not in ("0", "false", "no", "off")


def neutralise_html(raw: str) -> str:
    """Defense in depth (the CSP and the request filter are the real controls): drop <script>, <iframe>, <object>,
    <embed>, <applet>, <frameset>, <frame>, <base>, <link> and <meta http-equiv=refresh>. Repeats until stable so a
    nested construct such as `<scr<script>ipt>` cannot re-form a tag."""
    for _ in range(10):
        cleaned = _META_REFRESH_RE.sub("", _SINGLE_DANGEROUS_RE.sub("", raw))
        if cleaned == raw:
            break
        raw = cleaned
    return raw


def _kill_browser(marker: str) -> None:
    """Kill the Chromium started for one render, found by its unique `--cspm-render-id=<marker>` switch (Playwright's
    sync API is bound to the thread that created it, so browser.close() cannot be called from the watchdog)."""
    try:
        if os.name == "nt":
            script = (
                "Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -like '*"
                + marker + "*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"
            )
            subprocess.run(["powershell", "-NoProfile", "-NonInteractive", "-Command", script],
                           capture_output=True, timeout=30, check=False)
        elif os.path.isdir("/proc"):
            needle = marker.encode()
            me = os.getpid()
            for entry in os.listdir("/proc"):
                if not entry.isdigit() or int(entry) == me:
                    continue
                try:
                    with open(f"/proc/{entry}/cmdline", "rb") as fh:
                        if needle in fh.read():
                            os.kill(int(entry), 9)
                except OSError:
                    continue
        else:
            subprocess.run(["pkill", "-9", "-f", marker], capture_output=True, timeout=30, check=False)
    except Exception as e:  # best effort: the worker also ends by itself at its own timeouts
        _log.error("PDF render: failed to kill the browser (%s)", e)


class PDFService:
    """
    Service for rendering CSPM reports to PDF or HTML format.

    This service handles:
    - Building header and footer templates from metadata
    - Rendering HTML content to PDF using Playwright
    - Applying page break logic for long findings
    - Managing CSS for print layout
    """

    CLEAN_PRINT_CSS = r"""
/* Hide HTML header/footer unconditionally — Playwright provides its own */
.print-header, .print-footer {
  display: none !important;
  position: static !important;
  height: 0 !important;
  width: 0 !important;
  overflow: hidden !important;
  visibility: hidden !important;
  top: auto !important;
  bottom: auto !important;
  left: auto !important;
  right: auto !important;
}

@media print {
  html, body { height: auto !important; }
  body { margin: 0 !important; padding: 0 !important; overflow: visible !important; }
  .report-content, .page-section, .finding-card { overflow: visible !important; }
  .page-section { box-shadow: none !important; border-radius: 0 !important; padding-top: 4mm !important; }
  /* Reclaim the 45.35px (12mm) padding-bottom that the screen rule sets but the
     previous print reset did not clear. Reclaiming it restores ~45px of page budget
     per section and allows the card's margin-bottom to collapse out instead of
     consuming space. Section overhead: 2px border-top (from the inline <style> emitted
     by buildReportHtml() at findings.js:2744 — not this CSS, not assets/report.css which
     is not in the render path) + 15.12px padding-top = 17.12px total.
     See full arithmetic derivation in the module docstring and the JS evaluate block. */
  .page-section { padding-bottom: 0 !important; }
  .page-section { break-after: page !important; page-break-after: always !important; }
  .page-section:last-child { break-after: auto !important; page-break-after: auto !important; }
  /* Continuation pages share a finding across pages — override the navy 2px accent
     with a thin grey divider so readers do not mistake it for a new top-level section.
     No !important needed: specificity (0,1,0) matches .page-section, and CLEAN_PRINT_CSS
     is injected via add_style_tag() after the inline <style> block in the report HTML,
     so later source order wins without a specificity escalation. */
  .finding-continuation { border-top: 1px solid #e5e7eb; }
  /* Chapter 5 (findings-intro) is now a section-intro (not a page-section), so it has no
     card padding or break-after:page. Force it to start on a new page and zero the bottom
     margin so the first .finding-category-header appears flush below it. */
  .findings-intro {
    break-before: page !important; page-break-before: always !important;
    margin-bottom: 0 !important;
  }
  /* Remove the h2 top margin that would gap the category/severity header from the chapter heading. */
  .finding-category-header { margin-top: 0 !important; }
  .finding-category-header h2 { margin-top: 0 !important; }
  .finding-severity-header { margin-top: 0 !important; }
  .finding-severity-header h2 { margin-top: 0 !important; }
  /* Keep section headings and their intro paragraph glued to the table that
     follows. The break we need to suppress is INTERNAL to .section-intro,
     between its child siblings — not after the section itself. */
  .section-intro h1,
  .section-intro h2,
  .section-intro p { break-after: avoid !important; page-break-after: avoid !important; }
  /* Back-matter sections must start on a fresh page.
     :has() targets each section by its heading id without editing the locked findings.js.
     No !important: break-before: page is a forced break and supersedes break-after: auto
     on any preceding element per CSS Fragmentation Level 3 §3.2.
     Adjacent forced breaks (e.g. the preceding .page-section break-after:page plus this
     break-before:page) collapse into a single break — no blank page is created.
     #appendix-a: confirmed load-bearing — fixes mid-page start in the normal fixture.
     #recommendations: load-bearing ONLY for the zero-findings case. In a normal document
       (≥1 finding), the immediately preceding element is a .page-section.finding-page
       whose break-after:page !important already forces a fresh page, making this rule a
       no-op. In a zero-findings document the last element before recommendations is
       .findings-intro (break-after:auto), so without this rule recommendations starts
       mid-page and the document loses a page. Verified by render: with selector = 7 pages,
       without selector = 6 pages, on a zero-findings copy of gcp-devops v1.0 (2026-09-14). */
  section.section-intro:has(#recommendations),
  section.section-intro:has(#appendix-a) {
    break-before: page;
    page-break-before: always;
  }
  .finding-page { padding-top: 4mm !important; }
  /* Category heading: keep heading with the first card on the same page */
  .finding-category-header { break-after: avoid !important; page-break-after: avoid !important; }
  /* Cards now pre-split, each chunk fits on one page */
  /* break-inside without !important lets Chromium override for genuinely tiny chunks */
  .finding-card { break-inside: avoid; page-break-inside: avoid; overflow: visible !important; overflow-wrap: break-word !important; word-break: break-word !important; }
  .finding-header { break-inside: avoid !important; page-break-inside: avoid !important; break-after: avoid !important; }
  .finding-section-title { break-before: avoid !important; page-break-before: avoid !important; break-after: avoid !important; page-break-after: avoid !important; }
  .finding-card li { break-inside: avoid !important; page-break-inside: avoid !important; }
  /* RTL bullet-marker fix: list-style-position:inside keeps markers in the content
     box so Chromium places them on the start side (right) for RTL <li> elements.
     Hebrew <li> (no dir attr, inherits rtl from <html dir=rtl>) → marker on right ✓
     English <li dir=ltr> items keep marker on their own start side (left) ✓
     VULN findings mix both in one <ul> — per-item dir handles each independently.
     W3C CSS Writing Modes Level 3 §6.3: list markers are on the block-start side
     of the principal block box, which equals the inline-start side in normal flow.
     padding-right replaces browser default padding-left (wrong side in RTL context).
     .tag-list excluded: it uses list-style:none + inline-block — no marker to fix.
     Root cause note: gcp-devops fixture technical items are English (LTR), so
     left-side markers looked correct and masked this RTL bug for all prior runs.
     govil-subset Hebrew recs (p06, p07, p22, p27, p29) reproduce the defect. */
  .finding-card ul:not(.tag-list) {
    list-style-position: inside;
    padding-right: 16px;
    padding-left: 0;
  }
  .report-table tr {
    break-inside: avoid !important;
    page-break-inside: avoid !important;
  }
  /* break-inside REMOVED: the treatment and appendix tables are taller than one
     page, making `avoid` unsatisfiable. Chromium first honours it by pushing the
     whole table to the next fragmentainer — stranding the heading and leaving a
     ~92% blank page — then breaks the table anyway. Row atomicity is preserved by
     the .report-table tr rule below; <thead> repeats automatically because
     Chromium defaults thead to display: table-header-group (CSS 2.1 §17.5.1). */
  .report-table { break-inside: auto; page-break-inside: auto; }
  .report-table thead { break-after: avoid !important; page-break-after: avoid !important; }
  .detail-box { overflow: visible !important; max-height: none !important; }
}
"""

    def __init__(self, template_dir: Path | str | None = None):
        """
        Initialize the PDF service.

        Args:
            template_dir: Optional path to template directory (currently unused,
                         reserved for future Jinja2 template support)
        """
        self.template_dir = Path(template_dir) if template_dir else None

    def _build_header(self, meta: Dict[str, Any]) -> str:
        """
        Build the PDF header HTML from metadata.

        Args:
            meta: Report metadata dictionary containing client, env, reportDate,
                 consultant, and teamName fields

        Returns:
            HTML string for the header template
        """
        client    = html.escape(meta.get("client") or "__________")
        env       = html.escape(meta.get("env") or "__________")
        report_date = html.escape(meta.get("reportDate") or "DD/MM/YYYY")
        consultant  = html.escape(meta.get("consultant") or "")
        team_name   = html.escape(meta.get("teamName") or "CSPM Report")

        return f"""
    <div style="width:100%;box-sizing:border-box;padding:0 15mm;font-family:Arial;font-size:10px;">
      <div style="display:flex;justify-content:space-between;align-items:center;color:#0b3c5d;">
        <div>
          <div style="font-weight:700;font-size:11px;">{team_name}</div>
          <div style="color:#64748b;">{client} · {env}</div>
        </div>
        <div style="text-align:left;">
          <div style="color:#64748b;">תאריך הדו״ח: {report_date}</div>
          <div style="font-weight:700;">{consultant}</div>
        </div>
      </div>
      <div style="border-bottom:1px solid #cbd5e1;margin-top:6px;"></div>
    </div>"""

    def _build_footer(self, meta: Dict[str, Any]) -> str:
        """
        Build the PDF footer HTML from metadata.

        Args:
            meta: Report metadata dictionary containing reportDate and footerText fields

        Returns:
            HTML string for the footer template
        """
        report_date = html.escape(meta.get("reportDate") or "DD/MM/YYYY")
        footer_text = html.escape(meta.get("footerText") or "")

        return f"""
    <div style="width:100%;box-sizing:border-box;padding:0 15mm;font-family:Arial;font-size:10px;">
      <div style="border-top:1px solid #cbd5e1;margin-bottom:6px;"></div>
      <div style="display:flex;justify-content:space-between;align-items:center;color:#64748b;">
        <div dir="auto">{footer_text}</div>
        <div>תאריך הדו״ח: {report_date}</div>
        <div>עמוד <span class="pageNumber"></span> מתוך <span class="totalPages"></span></div>
      </div>
    </div>"""

    def render_html(self, report_data: str, meta: Dict[str, Any]) -> str:
        """
        Render report data to HTML string.

        This is a pass-through method that returns the HTML as-is.
        Can be extended to support template rendering in the future.

        Args:
            report_data: HTML content string
            meta: Report metadata dictionary

        Returns:
            HTML string ready for rendering or conversion to PDF
        """
        return report_data

    def render_pdf(self, html_content: str, meta: Dict[str, Any]) -> bytes:
        """
        Render HTML content to PDF bytes using Playwright.

        With PDF_HARDENED (default on) the render is limited to MAX_CONCURRENT_RENDERS at once (a caller waits up to
        SLOT_WAIT_S, then gets PDFBusyError) and runs under a hard RENDER_DEADLINE_S deadline (the browser is killed,
        PDFTimeoutError). PDF_HARDENED=0 renders exactly as before, in the calling thread, with no limits.

        Raises:
            RuntimeError: If PDF generation fails at any step (PDFBusyError / PDFTimeoutError are subclasses)
        """
        if not _hardened():
            return self._render_pdf_impl(html_content, meta)

        if not _RENDER_SLOTS.acquire(timeout=SLOT_WAIT_S):
            raise PDFBusyError(f"PDF renderer is busy ({MAX_CONCURRENT_RENDERS} renders in progress); try again shortly")
        try:
            marker = uuid.uuid4().hex
            outcome: Dict[str, Any] = {}

            def _work() -> None:
                try:
                    outcome["pdf"] = self._render_pdf_impl(html_content, meta, marker)
                except BaseException as e:  # handed back to the caller thread
                    outcome["error"] = e

            worker = threading.Thread(target=_work, name="pdf-render", daemon=True)
            worker.start()
            worker.join(RENDER_DEADLINE_S)
            if worker.is_alive():
                _log.error("PDF render exceeded %s s; killing the browser", RENDER_DEADLINE_S)
                _kill_browser(marker)
                worker.join(15)
                raise PDFTimeoutError(f"PDF rendering exceeded the {RENDER_DEADLINE_S} s limit")
            if "error" in outcome:
                raise outcome["error"]
            return outcome["pdf"]
        finally:
            _RENDER_SLOTS.release()

    def _on_blocked_request(self, url: str) -> None:
        """A network request the hardened renderer refused (the report HTML never makes any; seen = hostile HTML)."""
        _log.warning("PDF render: blocked a non-data request: %.200r", url)

    def _launch_browser(self, p: Any, marker: str | None):
        """Launch Chromium. Hardened: sandbox on (PDF_CHROMIUM_SANDBOX, default 1) with a logged fallback to no sandbox
        when the host cannot provide one (typically a container without user namespaces)."""
        if marker is None:
            return p.chromium.launch()
        args = [f"--cspm-render-id={marker}"]
        if _sandbox_wanted():
            try:
                return p.chromium.launch(chromium_sandbox=True, args=args)
            except PlaywrightError as e:
                _log.warning("PDF render: Chromium sandbox unavailable, launching without it (%.300s)", e)
        return p.chromium.launch(chromium_sandbox=False, args=args)

    def _block_websockets(self, context: Any) -> None:
        """context.route() does not see WebSockets. A route_web_socket handler that never calls connect_to_server()
        keeps the page's socket a local mock: nothing is sent to any server. (Calling ws.close() inside the handler
        deadlocks Playwright's sync dispatcher, verified on 1.60, so the mock is simply left unconnected.)"""
        context.route_web_socket("**", lambda ws: self._on_blocked_request(ws.url))

    def _open_hardened_page(self, browser: Any, document_html: str):
        """A page in a context that serves `document_html` (with the CSP response header) from the fake origin
        `_DOC_URL`, aborts every other request except data: / about: (no file://, no network) and closes WebSockets."""
        context = browser.new_context(java_script_enabled=True, service_workers="block", accept_downloads=False)
        body = document_html.encode("utf-8")

        def _route(route: Any) -> None:
            url = route.request.url
            if url == _DOC_URL:
                route.fulfill(status=200, headers=_document_headers(), content_type="text/html; charset=utf-8", body=body)
                return
            if url.startswith(("data:", "about:")):
                route.continue_()
                return
            self._on_blocked_request(url)
            route.abort()

        context.route("**/*", _route)
        self._block_websockets(context)
        page = context.new_page()
        page.set_default_timeout(PAGE_DEFAULT_TIMEOUT_MS)
        return page

    def _render_pdf_impl(self, html_content: str, meta: Dict[str, Any], marker: str | None = None) -> bytes:
        """
        Render HTML content to PDF bytes using Playwright.

        This method:
        1. Writes HTML to a temporary file
        2. Launches a Chromium browser instance
        3. Loads the HTML and applies print CSS
        4. Splits long finding cards across pages
        5. Generates PDF with custom headers/footers

        Args:
            html_content: Full HTML report content
            meta: Report metadata for header/footer generation

        Returns:
            PDF file content as bytes

        Raises:
            RuntimeError: If PDF generation fails at any step
        """
        browser = None
        hardened = marker is not None
        try:
            with tempfile.TemporaryDirectory() as tmpdir:
                html_path = Path(tmpdir) / "report.html"
                pdf_path = Path(tmpdir) / "report.pdf"

                if hardened:
                    # never touches the disk: served to the page by the context's route handler (see _open_hardened_page)
                    safe_html = neutralise_html(html_content)
                else:
                    try:
                        html_path.write_text(html_content, encoding="utf-8")
                    except Exception as e:
                        raise RuntimeError(f"Failed to write HTML file: {e}")

                header = self._build_header(meta)
                footer = self._build_footer(meta)

                try:
                    with sync_playwright() as p:
                        try:
                            browser = self._launch_browser(p, marker)
                        except PlaywrightError as e:
                            raise RuntimeError(
                                f"Failed to launch Chromium browser. "
                                f"Ensure Playwright is installed: {e}"
                            )
                        except Exception as e:
                            raise RuntimeError(f"Browser launch failed: {e}")

                        try:
                            page = self._open_hardened_page(browser, safe_html) if hardened else browser.new_page()
                            # A4 viewport at 96 DPI: 794 x 1123 px.
                            # Set viewport to printable A4 width (after 10mm left/right margins)
                            # so measurements match PDF.
                            page.set_viewport_size({"width": 720, "height": 900})
                            if hardened:
                                page.goto(_DOC_URL, wait_until="load", timeout=PAGE_DEFAULT_TIMEOUT_MS)
                            else:
                                page.goto(html_path.as_uri(), wait_until="load", timeout=30000)
                            # Force print media so @media print rules apply
                            page.emulate_media(media="print")
                            page.add_style_tag(content=self.CLEAN_PRINT_CSS)

                            # Remove HTML header/footer elements — Playwright provides its own
                            page.evaluate("""() => {
                                document.querySelectorAll('.print-header, .print-footer')
                                    .forEach(el => el.remove());
                            }""")

                            # Pre-render and measure: split long finding cards into
                            # multiple sections so each split chunk becomes a new section
                            # (with padding-top from CSS).
                            page.evaluate("""() => {
                                // ──────────────────────────────────────────────────────────────
                                // HEIGHT CONSTANTS — empirically derived 2026-09-14
                                // Measured in print-emulated headless Chromium with CLEAN_PRINT_CSS
                                // injected, viewport 720x900, using getComputedStyle /
                                // getBoundingClientRect.
                                //
                                // Printable height (A4 297mm, 30mm top + 20mm bottom margin):
                                //   (297 - 50) mm x (96 / 25.4) px/mm = 933.54 px
                                //
                                // .page-section overhead (after reclaiming padding-bottom):
                                //   border-top:     2.00 px  ← source: inline <style> block emitted
                                //                               by buildReportHtml() at findings.js:2744.
                                //                               CLEAN_PRINT_CSS does not set border-top
                                //                               on .page-section. assets/report.css is
                                //                               NOT in the render path — the backend
                                //                               never passes report_template.html to
                                //                               render_template(), so that file and its
                                //                               linked assets/report.css are dead code.
                                //   padding-top:   15.12 px  (4mm × 96/25.4)
                                //   padding-bottom: 0.00 px  (reclaimed via CLEAN_PRINT_CSS)
                                //   Total overhead = 17.12 px
                                //
                                // .finding-card border + padding: 22 px
                                //
                                // MAX_PAGE_CARD_HEIGHT_PX = 908
                                //   Measurement method: card.offsetHeight (border-box, excludes margins)
                                //   Derivation with 2px border: 933.54 (printable)
                                //              − 2.00 (border-top, findings.js:2744 inline <style>)
                                //              − 15.12 (padding-top, 4mm)
                                //              − 5.00 (safety margin)
                                //              = 911.42 → floor 911
                                //   ⚠ Constant kept at 908; now 3px over-conservative. Safe.
                                //
                                // MAX_PACK_HEIGHT_PX = 886
                                //   Measurement method: getBoundingClientRect delta (captures collapsed margins)
                                //   Derivation with 2px border: 933.54 (printable)
                                //              − 17.12 (section overhead: 2px border + 15.12px padding-top)
                                //              − 22.00 (card border + padding)
                                //              − 5.00 (safety margin)
                                //              = 889.42 → floor 889
                                //   ⚠ Constant kept at 886; now 3px over-conservative. Safe.
                                //
                                // These two constants measure DIFFERENT things with DIFFERENT methods.
                                // Do not conflate them: swapping the methods was the original bug.
                                // A sum-of-offsetHeight approach would require subtracting 48.72 px
                                // (worst-case collapsed margin) as an extra pessimistic allowance;
                                // BCR-delta avoids that entirely.
                                // ──────────────────────────────────────────────────────────────

                                // MAX_PAGE_CARD_HEIGHT_PX: early-return guard.
                                // Measurement method: card.offsetHeight (border-box, excludes margins).
                                const MAX_PAGE_CARD_HEIGHT_PX = 908;

                                // MAX_PACK_HEIGHT_PX: per-chunk packer budget.
                                // Measurement method: getBoundingClientRect delta (captures collapsed margins).
                                const MAX_PACK_HEIGHT_PX = 886;

                                // MIN_CONTINUATION_HEIGHT_PX: threshold below which a tail chunk
                                // is considered a stranded near-blank page and subject to
                                // merge-back. Empirically derived from
                                // instrument_packer_govil_full.py over the full govil production
                                // dataset (4770 findings, 457 multi-chunk cards):
                                //   Mode 1 (stranded tails): tops out at 179px in four quantised
                                //     clusters (~40px, ~88px, ~109px, ~179px); 343 of 457 tails.
                                //   Mode 2 (legitimate large tails): begins at 311px; 114 tails.
                                //   Gap: only 2 of 457 observations fall between 180px and 310px.
                                // Any threshold from ~180 to ~310px classifies all 457
                                // observations identically. 200px sits squarely in the gap.
                                // A previously-proposed 120px threshold would have cut through
                                // the ~109px cluster and misclassified 110 real stranded cases.
                                const MIN_CONTINUATION_HEIGHT_PX = 200;

                                // ── Eligible element types for descent splitting ──────────────────
                                // Register element tag names eligible for splitting at direct-child
                                // boundaries when they alone exceed MAX_PACK_HEIGHT_PX. Adding a new
                                // type (e.g. 'DIV' for .detail-box in a future commit) requires only
                                // adding to this constant — the splitting routine has no type-specific
                                // assumptions.
                                //
                                // OL NOTE — path is unproven: no template currently emits <ol>
                                // (grep across the repo confirms zero occurrences of <ol in any
                                // template or JS builder as of 2026-09-14). The OL branch in
                                // splitElement() — specifically the start= attribute continuation
                                // logic — has therefore never executed in a real render. The generic
                                // capability is deliberate and stays; verify the start= ordinal
                                // arithmetic with a real <ol> document before shipping any template
                                // that uses ordered lists inside finding cards.
                                const ELIGIBLE_SPLIT_TYPES = new Set(['UL', 'OL']);

                                /**
                                 * Split an oversized block element at direct-child boundaries.
                                 *
                                 * All child BCRs are read before any DOM mutation, consistent with
                                 * the packer's measurement discipline (BCR-delta, no offsetHeight
                                 * path). The wrapper is cloned with cloneNode(false) to preserve the
                                 * original's class list and all attributes (dir, style, data-*, etc.).
                                 *
                                 * Degenerate case: a single direct child whose BCR height alone
                                 * exceeds the budget cannot be split further. It is placed in its own
                                 * wrapper as-is. The wrapper will exceed the budget and Chromium will
                                 * handle the fragment. This is accepted — dropping or duplicating
                                 * content is worse.
                                 *
                                 * OL continuations: the `start` attribute is set so item ordinals
                                 * continue from where the previous piece ended. This is required for
                                 * RTL correctness — markers must not restart at 1 on a continuation
                                 * wrapper. An existing `start` attribute on the original OL is
                                 * honoured (e.g. if the OL itself begins at 3, piece 2 continues
                                 * from the correct ordinal, not from 1).
                                 *
                                 * @param {Element} el     - Element in ELIGIBLE_SPLIT_TYPES, live DOM
                                 * @param {number}  budget - Max height per piece in px (BCR-delta)
                                 * @returns {Element[]}    - Replacement elements in DOM order; >= 1
                                 */
                                function splitElement(el, budget) {
                                    const children = Array.from(el.children);
                                    if (children.length === 0) return [el];

                                    // Read all child BCRs before any DOM mutation.
                                    const childBcrs = new Map(
                                        children.map(c => [c, c.getBoundingClientRect()])
                                    );

                                    const isOl = el.tagName === 'OL';
                                    // Honour an existing start= attribute on the original OL.
                                    const olStart = isOl
                                        ? parseInt(el.getAttribute('start') || '1', 10)
                                        : 0;

                                    // Greedy grouping by BCR-delta: bottom of last child in group
                                    // minus top of first child in group. Captures inter-child
                                    // margin collapse exactly, same method as the outer packer.
                                    const pieces = []; // { children: Element[], startIndex: number }
                                    let pieceChildren = [];
                                    let pieceFirstBcr = null;
                                    let pieceStartIndex = 0;

                                    children.forEach((child, i) => {
                                        const bcr = childBcrs.get(child);
                                        if (pieceChildren.length === 0) {
                                            pieceChildren = [child];
                                            pieceFirstBcr = bcr;
                                        } else {
                                            const delta = bcr.bottom - pieceFirstBcr.top;
                                            if (delta > budget) {
                                                pieces.push({
                                                    children: pieceChildren,
                                                    startIndex: pieceStartIndex,
                                                });
                                                pieceStartIndex = i;
                                                pieceChildren = [child];
                                                pieceFirstBcr = bcr;
                                            } else {
                                                pieceChildren.push(child);
                                            }
                                        }
                                    });
                                    if (pieceChildren.length > 0) {
                                        pieces.push({
                                            children: pieceChildren,
                                            startIndex: pieceStartIndex,
                                        });
                                    }

                                    // No actual split needed — return original untouched.
                                    if (pieces.length <= 1) return [el];

                                    // Build a wrapper for each piece. cloneNode(false) copies all
                                    // attributes (class, dir, style, start…) without copying
                                    // children — children are moved below.
                                    const result = pieces.map((piece, pi) => {
                                        const wrapper = el.cloneNode(false);
                                        if (isOl && pi > 0) {
                                            // olStart = ordinal of children[0].
                                            // children[startIndex] → ordinal olStart + startIndex.
                                            wrapper.setAttribute(
                                                'start',
                                                String(olStart + piece.startIndex)
                                            );
                                        }
                                        piece.children.forEach(
                                            child => wrapper.appendChild(child)
                                        );
                                        return wrapper;
                                    });

                                    // Replace original element with split pieces in DOM.
                                    const parent = el.parentNode;
                                    result.forEach(piece => parent.insertBefore(piece, el));
                                    parent.removeChild(el);

                                    return result;
                                }

                                const cards = document.querySelectorAll('.finding-card');
                                cards.forEach((card) => {
                                    // Early-return guard: card.offsetHeight (border-box) vs MAX_PAGE_CARD_HEIGHT_PX.
                                    if (card.offsetHeight <= MAX_PAGE_CARD_HEIGHT_PX) return;

                                    // Card is too tall — split into per-page sections.
                                    const parentSection = card.closest('.finding-page');
                                    if (!parentSection) return;

                                    // ── Pre-split pass ────────────────────────────────────────────
                                    // Before the packer collects BCRs, descend into any direct child
                                    // that is in ELIGIBLE_SPLIT_TYPES and exceeds MAX_PACK_HEIGHT_PX
                                    // on its own. splitElement replaces the element in the DOM with
                                    // multiple smaller wrappers. The subsequent Array.from reads the
                                    // expanded set; packer BCRs are collected after this pass and are
                                    // therefore consistent with the post-split layout.
                                    Array.from(card.children).forEach(child => {
                                        if (!ELIGIBLE_SPLIT_TYPES.has(child.tagName)) return;
                                        if (child.getBoundingClientRect().height
                                                <= MAX_PACK_HEIGHT_PX) return;
                                        splitElement(child, MAX_PACK_HEIGHT_PX);
                                    });

                                    const children = Array.from(card.children);
                                    const headerEl = children.find(
                                        c => c.classList.contains('finding-header')
                                    );
                                    if (!headerEl) return;

                                    const headerIdx = children.indexOf(headerEl);
                                    const afterHeader = children.slice(headerIdx + 1);

                                    // ── Collect all BCRs before any DOM mutation ──────────────
                                    // Layout is frozen: print emulation is active and
                                    // CLEAN_PRINT_CSS is applied. Reading BCRs now ensures
                                    // measurements match the layout being split. Any DOM
                                    // mutation after this point would invalidate rects — read
                                    // everything needed before touching the DOM.
                                    const bcrOf = new Map();
                                    children.forEach(el => bcrOf.set(el, el.getBoundingClientRect()));

                                    // ── Greedy BCR-delta packer with section-boundary orphan guard ─
                                    // Fills each chunk to the hard cap (MAX_PACK_HEIGHT_PX = 886px),
                                    // then breaks. The orphan guard carries a .finding-section-title
                                    // that ends up last in a full chunk forward to the next page, so
                                    // no section heading is ever stranded without content below it.
                                    //
                                    // relDelta = BCR bottom of current element minus BCR top of the
                                    // first element in the current chunk (captures collapsed margins,
                                    // consistent with how MAX_PACK_HEIGHT_PX was derived).
                                    const chunks = [];
                                    let currentChunk = [headerEl];
                                    let chunkFirstBcr = bcrOf.get(headerEl);

                                    afterHeader.forEach((el) => {
                                        const elBcr = bcrOf.get(el);
                                        const relDelta = elBcr.bottom - chunkFirstBcr.top;
                                        const crossesCap = relDelta > MAX_PACK_HEIGHT_PX;

                                        if (currentChunk.length === 0) {            // chunk right after an oversized element
                                            currentChunk = [el];
                                            chunkFirstBcr = elBcr;
                                            return;
                                        }
                                        if (crossesCap && elBcr.height > MAX_PACK_HEIGHT_PX
                                                && !currentChunk[currentChunk.length - 1].classList.contains('finding-section-title')) {
                                            // oversized block: stays in the current chunk, Chromium fragments it in place
                                            currentChunk.push(el);
                                            chunks.push(currentChunk);
                                            currentChunk = [];
                                            return;
                                        }

                                        if (crossesCap) {
                                            // Avoid orphaned section title at page bottom:
                                            // carry it forward to the next page.
                                            const last = currentChunk[currentChunk.length - 1];
                                            if (last && last.classList.contains('finding-section-title')) {
                                                currentChunk.pop();
                                                chunks.push(currentChunk);
                                                currentChunk = [last, el];
                                                chunkFirstBcr = bcrOf.get(last);
                                            } else {
                                                chunks.push(currentChunk);
                                                currentChunk = [el];
                                                chunkFirstBcr = elBcr;
                                            }
                                        } else {
                                            currentChunk.push(el);
                                        }
                                    });
                                    if (currentChunk.length) chunks.push(currentChunk);

                                    // ── Min-tail merge with capacity check ────────────────────
                                    // Only merge the short tail into the previous chunk if the
                                    // combined height stays within MAX_PACK_HEIGHT_PX (BCR-delta
                                    // method). Without this check, merging could push the
                                    // receiving chunk back over budget — recreating the overflow
                                    // the packer was meant to prevent.
                                    while (chunks.length > 1) {
                                        const lastChunk = chunks[chunks.length - 1];
                                        const prevChunk = chunks[chunks.length - 2];

                                        // Tail height via BCR-delta (consistent with packer method).
                                        const tailFirst  = lastChunk[0];
                                        const tailLast   = lastChunk[lastChunk.length - 1];
                                        const tailHeight = lastChunk.length === 1
                                            ? bcrOf.get(tailFirst).height
                                            : bcrOf.get(tailLast).bottom - bcrOf.get(tailFirst).top;

                                        if (tailHeight < MIN_CONTINUATION_HEIGHT_PX) {
                                            // Capacity check: only merge if the receiving chunk
                                            // has room. Uses BCR-delta from prev chunk's first
                                            // element to tail's last element.
                                            const prevFirst    = prevChunk[0];
                                            const mergedLast   = lastChunk[lastChunk.length - 1];
                                            const mergedHeight =
                                                bcrOf.get(mergedLast).bottom - bcrOf.get(prevFirst).top;

                                            if (mergedHeight <= MAX_PACK_HEIGHT_PX) {
                                                chunks[chunks.length - 2] = prevChunk.concat(lastChunk);
                                                chunks.pop();
                                            } else {
                                                // Merging would overflow the receiving chunk — leave tail.
                                                break;
                                            }
                                        } else {
                                            break;
                                        }
                                    }

                                    // ── No single-chunk bail-out ──────────────────────────────
                                    // The old code returned early here when chunks.length <= 1,
                                    // leaving oversized cards for Chromium to break naturally.
                                    // Those natural breaks produced sub-200 px spill pages
                                    // (e.g. p38/p42) because Chromium, not the splitter, chose
                                    // the break point.
                                    //
                                    // We now always proceed to section creation. A single-chunk
                                    // card gets one page-section finding-page (structurally
                                    // identical to the original), ensuring all cards that passed
                                    // MAX_PAGE_CARD_HEIGHT_PX are rebuilt consistently rather
                                    // than silently left for the browser's fragmenter.

                                    // Build page sections. Continuation pages carry no header —
                                    // content flows directly from where the previous page ended.
                                    const newCards = chunks.map((chunk, i) => {
                                        const newSection = document.createElement('section');
                                        newSection.className = i === 0
                                            ? 'page-section finding-page'
                                            : 'page-section finding-continuation';

                                        const newCard = document.createElement('div');
                                        newCard.className = 'finding-card';
                                        // Keep the anchor on the first chunk so treatment-table
                                        // links and bookmarks still resolve (BL-34).
                                        if (i === 0 && card.id) newCard.id = card.id;
                                        chunk.forEach(el => newCard.appendChild(el));
                                        newSection.appendChild(newCard);
                                        return newSection;
                                    });

                                    // Insert new sections before the original and remove
                                    // the original.
                                    newCards.forEach(
                                        s => parentSection.parentNode.insertBefore(
                                            s, parentSection
                                        )
                                    );
                                    parentSection.remove();
                                });
                            }""")

                            page.pdf(
                                path=str(pdf_path),
                                format="A4",
                                print_background=True,
                                # Chromium only emits the bookmark outline for tagged PDFs.
                                outline=True,
                                tagged=True,
                                display_header_footer=True,
                                header_template=header,
                                footer_template=footer,
                                margin={
                                    "top": "30mm",
                                    "bottom": "20mm",
                                    "left": "10mm",
                                    "right": "10mm",
                                },
                            )
                        except PlaywrightError as e:
                            raise RuntimeError(f"PDF generation failed: {e}")
                        except Exception as e:
                            raise RuntimeError(f"Page rendering failed: {e}")
                        finally:
                            if browser:
                                try:
                                    browser.close()
                                except Exception:
                                    pass  # Best effort cleanup
                except RuntimeError:
                    raise  # Re-raise our custom errors
                except Exception as e:
                    raise RuntimeError(f"Playwright operation failed: {e}")

                try:
                    return pdf_path.read_bytes()
                except Exception as e:
                    raise RuntimeError(f"Failed to read generated PDF: {e}")
        except RuntimeError:
            raise  # Re-raise with context
        except Exception as e:
            raise RuntimeError(f"PDF rendering failed: {e}")
