"""PDF renderer hardening (security audit 2026-12-13: H1 renderer SSRF / file read, M6 render hang).

The renderer is real headless Chromium (Playwright), so these tests are skipped when Chromium or PyMuPDF is missing.
Layers are proven one by one: (1) tag stripping, (2) the document CSP (a real response header, round 2 N1), (3) the
request filter, (4) the WebSocket block, each with the other layers switched off, and then all together.
"""
from __future__ import annotations

import http.server
import os
import socket
import subprocess
import threading
import time

import pytest

pymupdf = pytest.importorskip("pymupdf")
sync_api = pytest.importorskip("playwright.sync_api")

from backend.services import pdf_service as ps  # noqa: E402
from backend.services.pdf_service import PDFService  # noqa: E402


@pytest.fixture(scope="module", autouse=True)
def _chromium_available():
    try:
        with sync_api.sync_playwright() as p:
            p.chromium.launch().close()
    except Exception as e:  # pragma: no cover - environment dependent
        pytest.skip(f"Chromium not available: {e}")


@pytest.fixture(autouse=True)
def _hardened_on(monkeypatch):
    monkeypatch.delenv("PDF_HARDENED", raising=False)
    monkeypatch.delenv("PDF_CHROMIUM_SANDBOX", raising=False)


class _Hits(http.server.BaseHTTPRequestHandler):
    hits: list = []

    def do_GET(self):  # noqa: N802
        type(self).hits.append(self.path)
        self.send_response(200)
        self.send_header("Content-Type", "image/gif")
        self.end_headers()
        self.wfile.write(b"GIF89a")

    def log_message(self, *a):  # silence
        pass


@pytest.fixture
def local_server():
    handler = type("H", (_Hits,), {"hits": []})
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield srv.server_address[1], handler.hits
    srv.shutdown()


def _hostile_html(port: int) -> str:
    return f"""<!DOCTYPE html><html dir="rtl"><head><meta charset="utf-8"><title>safe-title</title></head><body>
<p>VISIBLE-MARK</p>
<iframe src="file:///C:/Windows/win.ini" width="600" height="300"></iframe>
<iframe src="file:///etc/passwd" width="600" height="300"></iframe>
<iframe src="http://127.0.0.1:{port}/frame" width="600" height="300"></iframe>
<img src="http://127.0.0.1:{port}/img" width="50" height="50">
<img src="http://127.0.0.1:9/x" width="50" height="50">
<object data="http://127.0.0.1:{port}/object"></object>
<embed src="http://127.0.0.1:{port}/embed">
<link rel="stylesheet" href="http://127.0.0.1:{port}/css">
<style>@import url("http://127.0.0.1:{port}/import.css"); body {{ background: url(http://127.0.0.1:{port}/bg) }}</style>
<div style="background:url(file:///C:/Windows/win.ini)">x</div>
<script>document.title = 'pwned'; document.body.insertAdjacentHTML('beforeend', '<p>JS-RAN-' + 'MARK</p>');
fetch('http://127.0.0.1:{port}/fetch');</script>
<img src="x" onerror="document.title='pwned2'; document.body.insertAdjacentHTML('beforeend','<p>JS-RAN-' + 'MARK</p>')">
</body></html>"""


def _pdf_text_and_title(pdf: bytes):
    doc = pymupdf.open(stream=pdf, filetype="pdf")
    return "\n".join(p.get_text() for p in doc), (doc.metadata or {}).get("title")


def _render(monkeypatch, html: str):
    blocked: list = []
    monkeypatch.setattr(PDFService, "_on_blocked_request", lambda self, url: blocked.append(url))
    pdf = PDFService().render_pdf(html, {})
    return pdf, blocked


def _assert_nothing_loaded_or_ran(pdf: bytes, hits: list):
    text, title = _pdf_text_and_title(pdf)
    assert hits == [], f"the local server was contacted: {hits}"
    assert "VISIBLE-MARK" in text
    assert "JS-RAN-MARK" not in text, "page JavaScript ran"
    assert title == "safe-title", f"document.title was changed: {title!r}"
    assert "for 16-bit app support" not in text and "[fonts]" not in text and "root:" not in text, "a local file was rendered"


def test_hostile_html_all_layers(local_server, monkeypatch):
    port, hits = local_server
    pdf, blocked = _render(monkeypatch, _hostile_html(port))
    _assert_nothing_loaded_or_ran(pdf, hits)


def test_csp_and_request_filter_without_tag_stripping(local_server, monkeypatch):
    """Tags are NOT stripped: the CSP (and the request filter behind it) must still stop everything."""
    port, hits = local_server
    monkeypatch.setattr(ps, "neutralise_html", lambda raw: raw)
    pdf, blocked = _render(monkeypatch, _hostile_html(port))
    _assert_nothing_loaded_or_ran(pdf, hits)


def test_request_filter_alone(local_server, monkeypatch):
    """No tag stripping and no CSP: the context-level route handler must abort every non-data request."""
    port, hits = local_server
    monkeypatch.setattr(ps, "neutralise_html", lambda raw: raw)
    monkeypatch.setattr(ps, "_document_headers", lambda: {})
    pdf, blocked = _render(monkeypatch, _hostile_html(port))
    assert hits == [], f"the local server was contacted: {hits}"
    assert blocked, "the filter saw no request: the test HTML did not try the network"
    assert all(not u.startswith(("data:", "about:")) for u in blocked)
    text, _ = _pdf_text_and_title(pdf)
    assert "for 16-bit app support" not in text and "[fonts]" not in text and "root:" not in text


# ── Round 2 N1: the CSP cannot be neutralised by markup; WebSockets are closed ─────────────────────────────────────

class _TcpListener:
    """Records every TCP connection (a WebSocket handshake is one), without answering."""

    def __init__(self):
        self.sock = socket.socket()
        self.sock.bind(("127.0.0.1", 0))
        self.sock.listen(16)
        self.port = self.sock.getsockname()[1]
        self.connections: list = []
        self._open: list = []
        self._stop = False
        threading.Thread(target=self._run, daemon=True).start()

    def _run(self):
        self.sock.settimeout(0.2)
        while not self._stop:
            try:
                conn, addr = self.sock.accept()
            except socket.timeout:
                continue
            except OSError:
                return
            self.connections.append(addr)
            self._open.append(conn)

    def close(self):
        self._stop = True
        for c in self._open:
            c.close()
        self.sock.close()


@pytest.fixture
def tcp_listener():
    lst = _TcpListener()
    yield lst
    lst.close()


def _ws_js(port: int) -> str:
    return f"new WebSocket('ws://127.0.0.1:{port}/')"


def _bypass_documents(port: int, ws_port: int) -> dict:
    """Documents that used to move the injected CSP <meta> into a comment / text, switching the CSP off."""
    attack = f"""<img src=x onerror="{_ws_js(ws_port)}; fetch('http://127.0.0.1:{port}/fetch'); document.title='pwned'">"""
    head = '<meta charset="utf-8"><title>safe-title</title>'
    return {
        "comment-head": f"<!DOCTYPE html><html><!-- <head> --><head>{head}</head><body><p>VISIBLE-MARK</p>{attack}</body></html>",
        "title-head": f"<!DOCTYPE html><html><title>safe-<head>-title</title><body><p>VISIBLE-MARK</p>{attack}</body></html>",
        "no-head-comment": f"<!DOCTYPE html><!-- <head> --><html><body><p>VISIBLE-MARK</p><title>safe-title</title>{attack}</body></html>",
        "onerror-fetch-only": f"<!DOCTYPE html><html><head>{head}</head><body><p>VISIBLE-MARK</p><img src=x onerror=\"fetch('http://127.0.0.1:{port}/fetch')\"></body></html>",
    }


def _expected_title(name: str) -> str:
    return "safe-<head>-title" if name == "title-head" else "safe-title"


def _wait_for(pred, seconds: float = 1.0) -> None:
    end = time.time() + seconds
    while time.time() < end and not pred():
        time.sleep(0.05)


def test_csp_is_a_response_header_not_markup():
    """Why: a <meta> injected after the first `<head` match lands inside a comment / <title> for hostile HTML. Nothing is injected now."""
    assert not hasattr(ps, "inject_csp")
    headers = ps._document_headers()
    assert headers["Content-Security-Policy"] == ps._CSP
    for directive in ("default-src 'none'", "script-src 'none'", "connect-src 'none'", "frame-src 'none'", "object-src 'none'"):
        assert directive in ps._CSP


@pytest.mark.parametrize("name", ["comment-head", "title-head", "no-head-comment", "onerror-fetch-only"])
def test_markup_cannot_disable_the_csp_all_layers(name, local_server, tcp_listener, monkeypatch):
    port, hits = local_server
    pdf, blocked = _render(monkeypatch, _bypass_documents(port, tcp_listener.port)[name])
    _wait_for(lambda: tcp_listener.connections or hits, 0.5)
    assert tcp_listener.connections == [], f"a WebSocket / TCP connection was made: {tcp_listener.connections}"
    assert hits == [], f"the local HTTP server was contacted: {hits}"
    text, title = _pdf_text_and_title(pdf)
    assert "VISIBLE-MARK" in text
    if name != "onerror-fetch-only":
        assert title == _expected_title(name), f"document.title was changed: {title!r}"


@pytest.mark.parametrize("name", ["comment-head", "title-head", "no-head-comment"])
def test_csp_header_alone_holds_when_the_meta_is_defeated(name, local_server, tcp_listener, monkeypatch):
    """No tag stripping, no WebSocket block, no request-filter help for WebSockets: the CSP response header alone."""
    port, hits = local_server
    monkeypatch.setattr(ps, "neutralise_html", lambda raw: raw)
    monkeypatch.setattr(PDFService, "_block_websockets", lambda self, ctx: None)
    pdf, blocked = _render(monkeypatch, _bypass_documents(port, tcp_listener.port)[name])
    _wait_for(lambda: tcp_listener.connections or hits, 0.5)
    assert tcp_listener.connections == [] and hits == []
    assert _pdf_text_and_title(pdf)[1] == _expected_title(name)


def test_websocket_block_alone(tcp_listener, local_server, monkeypatch):
    """Page JavaScript DOES run here (no CSP, no stripping): the context must still never open the WebSocket."""
    port, hits = local_server
    monkeypatch.setattr(ps, "neutralise_html", lambda raw: raw)
    monkeypatch.setattr(ps, "_document_headers", lambda: {})
    seen = []
    monkeypatch.setattr(PDFService, "_on_blocked_request", lambda self, url: seen.append(url))
    pdf = PDFService().render_pdf(_bypass_documents(port, tcp_listener.port)["comment-head"], {})
    _wait_for(lambda: tcp_listener.connections, 0.5)
    assert _pdf_text_and_title(pdf)[1] == "pwned", "control: the page script really ran in this configuration"
    assert tcp_listener.connections == [], f"a WebSocket connection reached the listener: {tcp_listener.connections}"
    assert any(u.startswith("ws://127.0.0.1") for u in seen), "the WebSocket block did not see the attempt"
    assert hits == [], "fetch() must be aborted by the request filter"


def test_control_the_listener_does_see_an_unblocked_websocket(tcp_listener, local_server, monkeypatch):
    """Sensitivity control: with every layer switched off the same document DOES connect (so a zero above means something)."""
    port, hits = local_server
    monkeypatch.setattr(ps, "neutralise_html", lambda raw: raw)
    monkeypatch.setattr(ps, "_document_headers", lambda: {})
    monkeypatch.setattr(PDFService, "_block_websockets", lambda self, ctx: None)
    PDFService().render_pdf(_bypass_documents(port, tcp_listener.port)["comment-head"], {})
    _wait_for(lambda: tcp_listener.connections, 2.0)
    assert tcp_listener.connections, "control failed: the hostile document did not reach the listener even with no protection"


def test_slot_wait_is_short():
    assert ps.SLOT_WAIT_S == 5


def test_benign_report_still_renders_with_data_images(monkeypatch):
    px = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw=="
    html = f'<!DOCTYPE html><html><head><meta charset="utf-8"><title>t</title><style>p{{color:red}}</style></head><body><p>hello-mark</p><img src="{px}"></body></html>'
    pdf, blocked = _render(monkeypatch, html)
    assert blocked == []
    assert "hello-mark" in _pdf_text_and_title(pdf)[0]


def test_legacy_path_flag_off(monkeypatch):
    monkeypatch.setenv("PDF_HARDENED", "0")
    pdf = PDFService().render_pdf("<!DOCTYPE html><html><head><meta charset='utf-8'></head><body><p>legacy-mark</p></body></html>", {})
    assert "legacy-mark" in _pdf_text_and_title(pdf)[0]


def test_neutralise_html():
    raw = ('<p>a</p><SCRIPT type="x">1</SCRIPT><iframe src=x></iframe><object data=x></object><embed src=x><base href="http://e/">'
           '<link rel=stylesheet href=x><meta http-equiv="refresh" content="0;url=http://e/"><scr<script>ipt>alert(1)</scr</script>ipt>'
           '<frameset></frameset><applet code=x></applet><meta charset="utf-8"><p>b</p>')
    out = ps.neutralise_html(raw).lower()
    for tag in ("<script", "</script", "<iframe", "<object", "<embed", "<base", "<link", "<frameset", "<applet", "refresh"):
        assert tag not in out, tag
    assert "<p>a</p>" in out and "<p>b</p>" in out and '<meta charset="utf-8">' in out
    clean = "<html><body><p>&lt;script&gt; stays as text</p></body></html>"
    assert ps.neutralise_html(clean) == clean


def test_sandbox_fallback_is_logged(monkeypatch, caplog):
    calls = []

    class FakeChromium:
        def launch(self, **kw):
            calls.append(kw)
            if kw.get("chromium_sandbox"):
                raise sync_api.Error("No usable sandbox!")
            return "browser"

    class FakeP:
        chromium = FakeChromium()

    with caplog.at_level("WARNING"):
        assert PDFService()._launch_browser(FakeP(), "abc") == "browser"
    assert [c["chromium_sandbox"] for c in calls] == [True, False]
    assert "sandbox unavailable" in caplog.text
    calls.clear()
    monkeypatch.setenv("PDF_CHROMIUM_SANDBOX", "0")
    PDFService()._launch_browser(FakeP(), "abc")
    assert [c["chromium_sandbox"] for c in calls] == [False]
    calls.clear()
    assert PDFService()._launch_browser(FakeP(), None) == "browser"  # legacy: plain launch()
    assert calls == [{}]


def test_real_sandbox_launch_reports_status(caplog):
    """Informational: on this host Chromium either runs sandboxed or falls back with a logged warning."""
    with caplog.at_level("WARNING"):
        with sync_api.sync_playwright() as p:
            PDFService()._launch_browser(p, "sbx-probe").close()
    print("sandbox fallback used" if "sandbox unavailable" in caplog.text else "sandbox active")


# ── M6: deadline + concurrency ─────────────────────────────────────────────────────────────────────────────────────

def _pids_with(marker: str) -> list:
    if os.name == "nt":
        script = f"Get-CimInstance Win32_Process | Where-Object {{ $_.ProcessId -ne $PID -and $_.CommandLine -like '*{marker}*' }} | ForEach-Object {{ $_.ProcessId }}"
        out = subprocess.run(["powershell", "-NoProfile", "-Command", script], capture_output=True, text=True).stdout
        return [x for x in out.split() if x.isdigit()]
    out = subprocess.run(["pgrep", "-f", marker], capture_output=True, text=True).stdout
    return out.split()


def test_deadline_kills_the_browser(monkeypatch):
    markers: list = []
    real_kill = ps._kill_browser
    monkeypatch.setattr(ps, "_kill_browser", lambda m: (markers.append(m), real_kill(m))[1])
    monkeypatch.setattr(ps, "RENDER_DEADLINE_S", 6)

    from playwright.sync_api import Page
    real_eval = Page.evaluate

    def hang(self, expression, arg=None):
        return real_eval(self, "() => { while (true) {} }")

    monkeypatch.setattr(Page, "evaluate", hang)
    t0 = time.time()
    with pytest.raises(ps.PDFTimeoutError):
        PDFService().render_pdf("<html><body><p>x</p></body></html>", {})
    assert time.time() - t0 < 40
    assert len(markers) == 1
    time.sleep(1)
    assert _pids_with(markers[0]) == [], "the browser survived the kill"
    # the slot was released: a normal render works right after
    monkeypatch.undo()
    pdf = PDFService().render_pdf("<html><body><p>after-mark</p></body></html>", {})
    assert "after-mark" in _pdf_text_and_title(pdf)[0]


def test_deadline_infinite_loop_page_script_legacy_path_is_not_limited(monkeypatch):
    """PDF_HARDENED=0 keeps the old behaviour: no worker thread, no semaphore (documented, not exercised with a hang)."""
    monkeypatch.setenv("PDF_HARDENED", "0")
    sem = threading.BoundedSemaphore(1)
    sem.acquire()
    monkeypatch.setattr(ps, "_RENDER_SLOTS", sem)
    pdf = PDFService().render_pdf("<html><body><p>nolimit-mark</p></body></html>", {})
    assert "nolimit-mark" in _pdf_text_and_title(pdf)[0]


def test_busy_error_when_no_slot(monkeypatch):
    sem = threading.BoundedSemaphore(1)
    sem.acquire()
    monkeypatch.setattr(ps, "_RENDER_SLOTS", sem)
    monkeypatch.setattr(ps, "SLOT_WAIT_S", 1)
    t0 = time.time()
    with pytest.raises(ps.PDFBusyError, match="busy"):
        PDFService().render_pdf("<html><body>x</body></html>", {})
    assert time.time() - t0 < 5
    assert issubclass(ps.PDFBusyError, RuntimeError)


def test_at_most_two_concurrent_renders(monkeypatch):
    assert ps.MAX_CONCURRENT_RENDERS == 2
    active = {"now": 0, "max": 0}
    lock = threading.Lock()

    def fake_impl(self, html, meta, marker=None):
        with lock:
            active["now"] += 1
            active["max"] = max(active["max"], active["now"])
        time.sleep(0.4)
        with lock:
            active["now"] -= 1
        return b"%PDF-fake"

    monkeypatch.setattr(PDFService, "_render_pdf_impl", fake_impl)
    threads = [threading.Thread(target=lambda: PDFService().render_pdf("<p>x</p>", {})) for _ in range(6)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert active["max"] == 2
