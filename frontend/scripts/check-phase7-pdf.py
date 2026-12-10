#!/usr/bin/env python
"""
Phase 7 (UI upgrade), package G2: PDF-geometry equivalence of the NEW TypeScript report-HTML builder against the LEGACY builder, through the SAME untouched
backend `/api/render-pdf`.

What it does
  1. Copies the app (code only, no instance/, no uploads/, no real DB) into a TEMP dir outside the repo, starts the real Flask app there on port 8774 with a
     FRESH temp SQLite DB (never port 8080, never the real DB; /api/render-pdf does not read the DB). The script owns the process and kills the whole process
     tree at the end (also on failure / Ctrl-C), deletes the temp dir and verifies that the port is free again.
  2. Runs `scripts/lib/phase7-pdf-build.vitest.ts` (vitest, own config `scripts/phase7-pdf.vitest.config.ts`) which writes, per case, the LEGACY html (oracle
     captured from the real legacy page), the NEW html (the port), the html of the new APP path, the exact legacy request body and the exact body the new
     exporter would POST (`buildPdfBody`: whitelisted meta).
  3. Asserts that legacy html == new html == app-path html byte for byte, then renders with the SAME server:
        A   legacy body (html + the 17-key meta the legacy button sent)             -> pdf A
        A2  the same legacy body once more                                          -> noise floor (is the renderer deterministic?)
        B   NEW html + the legacy meta                                              -> pdf B   (step 2: same input, only the html producer differs)
        C   the NEW exporter body (new html + whitelisted 7-key meta)               -> pdf C   (step 3: the real request path)
     and compares A:A2, A:B and A:C with PyMuPDF: page count, page sizes, per-page text, header band and footer band text, per-page text/image block
     bounding boxes (tolerance 0.5 pt), link count, and a raster diff at 72 dpi (max ratio of differing pixels over the pages). PDF bytes are NOT compared
     (the file carries creation timestamps).

Usage (UPPERCASE drive letter on Windows):
    cd "C:/Users/maory/Desktop/github/cspm-report-builder/frontend"
    python -I scripts/check-phase7-pdf.py [--only REGEX] [--report out.json] [--keep-pdfs DIR] [--port 8774]
Exit code 0 = every case equal, 1 = a difference (or an infrastructure failure). Needs: python with the app requirements, PyMuPDF, numpy, node, Playwright's
Chromium (used by pdf_service.py), free port 8774.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

import numpy as np
import pymupdf

HERE = Path(__file__).resolve().parent
FRONTEND = HERE.parent
ROOT = FRONTEND.parent
BBOX_TOL = 0.5  # pt
RASTER_FAIL_RATIO = 0.0  # any differing pixel is reported as a difference (the renderer is expected to be deterministic; A:A2 shows the noise floor)
HEADER_BAND = 85.04  # 30 mm top margin in pt (pdf_service)
FOOTER_BAND = 56.7  # 20 mm bottom margin in pt


# ----------------------------------------------------------------------------------------------------------------------------------- server

class TempApp:
    """The real Flask app, copied to a temp dir, owned by this script."""

    def __init__(self, port: int):
        self.port = port
        self.base = f"http://127.0.0.1:{port}"
        self.tmp = Path(tempfile.mkdtemp(prefix="p7pdf-app-"))
        self.proc: subprocess.Popen | None = None
        self.log = None

    def port_busy(self) -> bool:
        with socket.socket() as s:
            s.settimeout(1)
            return s.connect_ex(("127.0.0.1", self.port)) == 0

    def start(self) -> None:
        if self.port_busy():
            raise RuntimeError(f"port {self.port} is already in use: refusing to start")
        # code only: never instance/ (the real DB), uploads/, output/, data/, certs/
        for name in ["app.py", "index.html", "alembic.ini", "backend", "static", "templates", "migrations", "services", "blueprints", "assets"]:
            src = ROOT / name
            if src.is_dir():
                shutil.copytree(src, self.tmp / name, ignore=shutil.ignore_patterns("__pycache__", "*.pyc"))
            elif src.is_file():
                shutil.copy2(src, self.tmp / name)
        env = {k: v for k, v in os.environ.items() if not re.match(r"^(DATABASE_URL|APP_TOKEN|GOOGLE_|WIZI_|GEMINI_|RATE_LIMIT)", k)}
        env.update({"PORT": str(self.port), "FLASK_DEBUG": "0", "PYTHONUTF8": "1", "RATE_LIMIT_MAX": "0", "AUTH_DISABLED": "1"})
        self.log = open(self.tmp / "server.log", "ab")
        flags = subprocess.CREATE_NEW_PROCESS_GROUP if os.name == "nt" else 0
        self.proc = subprocess.Popen([sys.executable, "app.py"], cwd=str(self.tmp), env=env, stdout=self.log, stderr=self.log, creationflags=flags)
        for _ in range(120):
            try:
                with urllib.request.urlopen(f"{self.base}/api/health", timeout=2) as r:
                    if r.status == 200:
                        return
            except Exception:
                time.sleep(0.5)
        tail = (self.tmp / "server.log").read_text(errors="replace")[-1500:]
        raise RuntimeError(f"the temp app did not start within 60 s\n{tail}")

    def stop(self) -> None:
        if self.proc and self.proc.poll() is None:
            if os.name == "nt":
                subprocess.run(["taskkill", "/PID", str(self.proc.pid), "/T", "/F"], capture_output=True)
            else:
                self.proc.kill()
            try:
                self.proc.wait(timeout=15)
            except Exception:
                pass
        if self.log:
            self.log.close()
        for _ in range(5):
            try:
                shutil.rmtree(self.tmp)
                break
            except Exception:
                time.sleep(1)

    def render(self, body: bytes, query: str = "") -> tuple[int, bytes, float]:
        req = urllib.request.Request(f"{self.base}/api/render-pdf{query}", data=body, method="POST", headers={"Content-Type": "application/json"})
        t0 = time.perf_counter()
        try:
            with urllib.request.urlopen(req, timeout=300) as r:
                data = r.read()
                return r.status, data, time.perf_counter() - t0
        except urllib.error.HTTPError as e:
            return e.code, e.read(), time.perf_counter() - t0


# ------------------------------------------------------------------------------------------------------------------------------- comparison

def text_of(page: "pymupdf.Page", clip: "pymupdf.Rect | None" = None) -> str:
    return page.get_text("text", clip=clip)


def first_text_diff(a: str, b: str) -> str:
    n = min(len(a), len(b))
    i = 0
    while i < n and a[i] == b[i]:
        i += 1
    return f"offset {i}: {a[max(0, i - 30):i + 50]!r} vs {b[max(0, i - 30):i + 50]!r}"


def compare_pdfs(pa: bytes, pb: bytes) -> dict:
    """PyMuPDF comparison of two PDFs. Never compares bytes."""
    da = pymupdf.open(stream=pa, filetype="pdf")
    db = pymupdf.open(stream=pb, filetype="pdf")
    out: dict = {"pagesA": da.page_count, "pagesB": db.page_count}
    out["pages_equal"] = da.page_count == db.page_count
    sizes_equal = True
    text_equal = True
    hf_equal = True
    blocks_equal = True
    links_equal = True
    max_delta = 0.0
    raster_max = 0.0
    first: dict = {}
    n = min(da.page_count, db.page_count)
    for i in range(n):
        a, b = da[i], db[i]
        if (round(a.rect.width, 3), round(a.rect.height, 3)) != (round(b.rect.width, 3), round(b.rect.height, 3)):
            sizes_equal = False
            first.setdefault("size", f"page {i + 1}: {a.rect.width}x{a.rect.height} vs {b.rect.width}x{b.rect.height}")
        ta, tb = text_of(a), text_of(b)
        if ta != tb:
            text_equal = False
            first.setdefault("text", f"page {i + 1}: {first_text_diff(ta, tb)}")
        ha, hb = text_of(a, pymupdf.Rect(0, 0, a.rect.width, HEADER_BAND)), text_of(b, pymupdf.Rect(0, 0, b.rect.width, HEADER_BAND))
        fa = text_of(a, pymupdf.Rect(0, a.rect.height - FOOTER_BAND, a.rect.width, a.rect.height))
        fb = text_of(b, pymupdf.Rect(0, b.rect.height - FOOTER_BAND, b.rect.width, b.rect.height))
        if ha != hb:
            hf_equal = False
            first.setdefault("header", f"page {i + 1}: {first_text_diff(ha, hb)}")
        if fa != fb:
            hf_equal = False
            first.setdefault("footer", f"page {i + 1}: {first_text_diff(fa, fb)}")
        ba, bb = a.get_text("blocks"), b.get_text("blocks")
        if len(ba) != len(bb):
            blocks_equal = False
            first.setdefault("blocks", f"page {i + 1}: {len(ba)} blocks vs {len(bb)} blocks")
        for j in range(min(len(ba), len(bb))):
            d = max(abs(ba[j][k] - bb[j][k]) for k in range(4))
            if d > max_delta:
                max_delta = d
            if d > BBOX_TOL:
                blocks_equal = False
                first.setdefault("bbox", f"page {i + 1} block {j}: delta {d:.3f} pt, {tuple(round(v, 2) for v in ba[j][:4])} vs {tuple(round(v, 2) for v in bb[j][:4])}, text {ba[j][4][:60]!r}")
            if ba[j][6] != bb[j][6] or (ba[j][6] == 0 and ba[j][4] != bb[j][4]):
                blocks_equal = False
                first.setdefault("blocks", f"page {i + 1} block {j}: type/text differ ({ba[j][4][:50]!r} vs {bb[j][4][:50]!r})")
        la, lb = a.get_links(), b.get_links()
        if [(l.get("uri"), l.get("page"), tuple(round(v, 1) for v in l["from"])) for l in la] != [(l.get("uri"), l.get("page"), tuple(round(v, 1) for v in l["from"])) for l in lb]:
            links_equal = False
            first.setdefault("links", f"page {i + 1}: {len(la)} vs {len(lb)} links (or a target / rect differs)")
        pxa, pxb = a.get_pixmap(dpi=72, alpha=False), b.get_pixmap(dpi=72, alpha=False)
        if (pxa.width, pxa.height, pxa.n) != (pxb.width, pxb.height, pxb.n):
            raster_max = max(raster_max, 1.0)
        else:
            arr_a = np.frombuffer(pxa.samples, dtype=np.uint8).reshape(pxa.height, pxa.width, pxa.n)
            arr_b = np.frombuffer(pxb.samples, dtype=np.uint8).reshape(pxb.height, pxb.width, pxb.n)
            ratio = float((arr_a != arr_b).any(axis=2).mean())
            if ratio > raster_max:
                raster_max = ratio
            if ratio > RASTER_FAIL_RATIO:
                first.setdefault("raster", f"page {i + 1}: {ratio * 100:.4f}% pixels differ")
    out.update(sizes_equal=sizes_equal, text_equal=text_equal, header_footer_equal=hf_equal, blocks_equal=blocks_equal, links_equal=links_equal,
               bbox_max_delta=round(max_delta, 4), raster_max_ratio=raster_max, first_difference=first)
    if not out["pages_equal"]:
        first.setdefault("pages", f"{da.page_count} pages vs {db.page_count} pages")
    out["equal"] = (out["pages_equal"] and sizes_equal and text_equal and hf_equal and blocks_equal and max_delta <= BBOX_TOL and links_equal
                    and raster_max <= RASTER_FAIL_RATIO)
    da.close()
    db.close()
    return out


def head_foot_sample(pdf: bytes) -> dict:
    d = pymupdf.open(stream=pdf, filetype="pdf")
    p = d[0]
    res = {
        "header": " | ".join(text_of(p, pymupdf.Rect(0, 0, p.rect.width, HEADER_BAND)).split()),
        "footer": " | ".join(text_of(p, pymupdf.Rect(0, p.rect.height - FOOTER_BAND, p.rect.width, p.rect.height)).split()),
        "page_size_pt": [round(p.rect.width, 2), round(p.rect.height, 2)],
    }
    d.close()
    return res



def negative_control(app: TempApp, legacy_body: dict, legacy_html: str, query: str, pdf_a: bytes) -> dict:
    """Proves the comparison can fail: (1) one changed footer word in the meta, (2) a 12 px paragraph inserted at the top of the body. Both must be reported as different."""
    meta2 = dict(legacy_body["meta"], footerText=str(legacy_body["meta"].get("footerText", "")) + " X")
    st, d1, _ = app.render(json.dumps({"html": legacy_html, "meta": meta2}).encode("utf-8"), query)
    html2 = re.sub(r"<body[^>]*>", lambda m: m.group(0) + '<p style="margin:0;height:12px;font-size:8px">shift</p>', legacy_html, count=1)
    st2, d2, _ = app.render(json.dumps({"html": html2, "meta": legacy_body["meta"]}).encode("utf-8"), query)
    c1 = compare_pdfs(pdf_a, d1) if st == 200 else {}
    c2 = compare_pdfs(pdf_a, d2) if st2 == 200 else {}
    return {
        "footer_meta_detected": bool(c1) and not c1["equal"] and "footer" in c1["first_difference"],
        "footer_first_difference": c1.get("first_difference", {}).get("footer"),
        "layout_shift_detected": bool(c2) and not c2["equal"],
        "layout_shift_first_difference": {k: v for k, v in c2.get("first_difference", {}).items() if k in ("pages", "bbox", "raster", "text")},
        "layout_shift_bbox_max_delta": c2.get("bbox_max_delta"),
    }

# ----------------------------------------------------------------------------------------------------------------------------------- driver

def run_helper(out_dir: Path) -> None:
    """vitest writes the inputs. Needs the UPPERCASE drive letter in cwd on Windows."""
    cwd = str(FRONTEND)
    if os.name == "nt" and len(cwd) > 1 and cwd[1] == ":":
        cwd = cwd[0].upper() + cwd[1:]
    env = dict(os.environ, P7_OUT=str(out_dir))
    node = shutil.which("node")
    if not node:
        raise RuntimeError("node not found on PATH")
    r = subprocess.run([node, "node_modules/vitest/vitest.mjs", "run", "--config", "scripts/phase7-pdf.vitest.config.ts"], cwd=cwd, env=env,
                       capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=600)
    if r.returncode != 0:
        raise RuntimeError(f"vitest helper failed ({r.returncode}):\n{r.stdout[-3000:]}\n{r.stderr[-3000:]}")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8774)
    ap.add_argument("--only", help="regex on the case id (development)")
    ap.add_argument("--report", help="write the full JSON report here")
    ap.add_argument("--keep-pdfs", help="copy the rendered PDFs (A, B, C per case) into this directory (they hold only synthetic data)")
    args = ap.parse_args()
    if args.port == 8080:
        print("refusing port 8080")
        return 2

    app = TempApp(args.port)
    inputs = Path(tempfile.mkdtemp(prefix="p7pdf-in-"))
    keep = Path(args.keep_pdfs) if args.keep_pdfs else None
    if keep:
        keep.mkdir(parents=True, exist_ok=True)
    results: list[dict] = []
    neg_control: dict | None = None
    failed = 0
    problems: list[str] = []

    def on_signal(_s, _f):  # Ctrl-C / SIGTERM: fall through to the finally block via an exception
        raise KeyboardInterrupt

    signal.signal(signal.SIGINT, on_signal)
    try:
        signal.signal(signal.SIGTERM, on_signal)
    except Exception:
        pass

    try:
        print(f"PyMuPDF {pymupdf.__version__} (MuPDF {pymupdf.mupdf_version}), numpy {np.__version__}, python {sys.version.split()[0]}")
        print("building the inputs with vitest ...")
        run_helper(inputs)
        manifest = json.loads((inputs / "manifest.json").read_text(encoding="utf-8"))["cases"]
        if args.only:
            manifest = [c for c in manifest if re.search(args.only, c["id"])]
        print(f"{len(manifest)} cases; starting the temp app on {app.base} (temp copy {app.tmp}, fresh DB) ...")
        app.start()

        for c in manifest:
            cid = c["id"]
            legacy_html = (inputs / f"{cid}.legacy.html").read_text(encoding="utf-8")
            new_html = (inputs / f"{cid}.new.html").read_text(encoding="utf-8")
            app_html = (inputs / f"{cid}.app.html").read_text(encoding="utf-8")
            legacy_body = (inputs / f"{cid}.legacy-body.json").read_bytes()
            new_body = (inputs / f"{cid}.new-body.json").read_bytes()
            q = c["query"]
            r: dict = {"id": cid, "label": c["label"], "kind": c["kind"], "findings": c["findings"], "html_chars": len(legacy_html),
                       "html_equal": legacy_html == new_html, "app_html_equal": legacy_html == app_html}
            # the string equality is re-checked here on the files, as the first assertion (the helper's flags are only a cross-check)
            if not (r["html_equal"] and r["app_html_equal"]) or not (c["legacyEqualsNew"] and c["legacyEqualsApp"]):
                problems.append(f"{cid}: HTML NOT byte-equal (legacy:new {r['html_equal']}, legacy:app {r['app_html_equal']})")
                failed += 1
            lb = json.loads(legacy_body)
            nb = json.loads(new_body)
            if lb["html"] != legacy_html or nb["html"] != app_html:
                problems.append(f"{cid}: the body files do not carry the expected html")
                failed += 1
            # meta whitelist: the 7 keys the backend reads must be identical to what the legacy button sent
            meta_diff = {k: (lb["meta"].get(k), nb["meta"].get(k)) for k in ("client", "env", "reportDate", "consultant", "teamName", "footerText") if lb["meta"].get(k) != nb["meta"].get(k)}
            r["meta_keys_legacy"] = len(lb["meta"])
            r["meta_keys_new"] = len(nb["meta"])
            r["meta_read_by_header_footer_diff"] = meta_diff
            r["meta_cloud_diff"] = None if lb["meta"].get("cloud") == nb["meta"].get("cloud") else (lb["meta"].get("cloud"), nb["meta"].get("cloud"))

            body_b = json.dumps({"html": new_html, "meta": lb["meta"]}).encode("utf-8")
            sent = {"A": legacy_body, "A2": legacy_body, "B": body_b, "C": new_body}
            pdfs: dict[str, bytes] = {}
            timing: dict[str, float] = {}
            for name, body in sent.items():
                status, data, secs = app.render(body, q)
                if status != 200 or not data.startswith(b"%PDF"):
                    problems.append(f"{cid}: render {name} failed: HTTP {status} {data[:200]!r}")
                    failed += 1
                    break
                pdfs[name] = data
                timing[name] = round(secs, 2)
            if len(pdfs) < 4:
                r["error"] = "render failed"
                results.append(r)
                print(f"{cid:34} RENDER FAILED")
                continue
            r["render_seconds"] = timing
            r["pdf_bytes"] = {k: len(v) for k, v in pdfs.items()}
            r["noise_A_A2"] = compare_pdfs(pdfs["A"], pdfs["A2"])
            r["step2_A_B"] = compare_pdfs(pdfs["A"], pdfs["B"])
            r["step3_A_C"] = compare_pdfs(pdfs["A"], pdfs["C"])
            r["sample"] = head_foot_sample(pdfs["A"]) if cid.startswith(("c01-", "c15-", "c21-")) else None
            r["sample_C"] = head_foot_sample(pdfs["C"]) if cid.startswith(("c01-", "c15-", "c21-")) else None
            for step in ("noise_A_A2", "step2_A_B", "step3_A_C"):
                if not r[step]["equal"]:
                    failed += 1
                    problems.append(f"{cid} {step}: {json.dumps(r[step]['first_difference'], ensure_ascii=False)}")
            if neg_control is None:
                neg_control = negative_control(app, lb, legacy_html, q, pdfs["A"])
                print("negative control: " + json.dumps(neg_control, ensure_ascii=False), flush=True)
                if not (neg_control["footer_meta_detected"] and neg_control["layout_shift_detected"]):
                    failed += 1
                    problems.append("NEGATIVE CONTROL FAILED: the comparison did not notice a deliberate difference")
            if keep:
                for k in ("A", "B", "C"):
                    (keep / f"{cid}.{k}.pdf").write_bytes(pdfs[k])
            results.append(r)
            s2, s3, nz = r["step2_A_B"], r["step3_A_C"], r["noise_A_A2"]
            print(f"{cid:34} pages {s2['pagesA']:>3}  html={'=' if r['html_equal'] and r['app_html_equal'] else 'DIFF'}  "
                  f"noise {'=' if nz['equal'] else 'DIFF'}  step2 {'=' if s2['equal'] else 'DIFF'} (bbox {s2['bbox_max_delta']}, raster {s2['raster_max_ratio']:.5f})  "
                  f"step3 {'=' if s3['equal'] else 'DIFF'} (bbox {s3['bbox_max_delta']}, raster {s3['raster_max_ratio']:.5f})  "
                  f"t={timing['A']}s/{timing['C']}s  {r['pdf_bytes']['A'] // 1024} KiB", flush=True)
    except KeyboardInterrupt:
        print("interrupted")
        failed += 1
    except Exception as e:  # infrastructure failure: report, still clean up
        print(f"FAILED: {e}")
        failed += 1
        problems.append(str(e))
    finally:
        app.stop()
        shutil.rmtree(inputs, ignore_errors=True)
        busy = app.port_busy()
        print(f"temp app stopped; port {args.port} {'STILL IN USE' if busy else 'is free'}; temp copy {'removed' if not app.tmp.exists() else 'NOT removed: ' + str(app.tmp)}")
        if busy:
            failed += 1

    if results:
        ok = sum(1 for r in results if r.get("step2_A_B", {}).get("equal") and r.get("step3_A_C", {}).get("equal") and r["html_equal"] and r["app_html_equal"])
        print(f"\n{ok}/{len(results)} cases equal in step 2 and step 3 (HTML byte-equal, same pages, sizes, text, header/footer, bboxes <= {BBOX_TOL} pt, raster 0)")
        mx = lambda step, key: max((r[step][key] for r in results if step in r), default=0)  # noqa: E731
        print(f"max bbox delta: noise {mx('noise_A_A2', 'bbox_max_delta')}, step2 {mx('step2_A_B', 'bbox_max_delta')}, step3 {mx('step3_A_C', 'bbox_max_delta')} pt; "
              f"max raster ratio: noise {mx('noise_A_A2', 'raster_max_ratio'):.6f}, step2 {mx('step2_A_B', 'raster_max_ratio'):.6f}, step3 {mx('step3_A_C', 'raster_max_ratio'):.6f}")
        metas = [(r["id"], r["meta_read_by_header_footer_diff"], r["meta_cloud_diff"]) for r in results if r["meta_read_by_header_footer_diff"] or r["meta_cloud_diff"]]
        print(f"meta (legacy 17 keys vs whitelisted 7): {len(metas)} cases differ on a key the header / footer / file name reads" + (f": {metas}" if metas else ""))
    for p in problems:
        print("PROBLEM:", p)
    if args.report:
        Path(args.report).write_text(json.dumps({"pymupdf": pymupdf.__version__, "results": results, "problems": problems}, ensure_ascii=False, indent=1), encoding="utf-8")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
