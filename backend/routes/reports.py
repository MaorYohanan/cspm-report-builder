"""
Reports Blueprint - PDF rendering and export routes.

Routes:
  POST /api/render-pdf       → accepts JSON state, returns PDF
  POST /api/export/xlsx      → findings as formatted XLSX workbook (BL-40)
  POST /api/export-zip       → renders PDF + findings JSON, returns ZIP bundle
"""

from __future__ import annotations

import io
import logging
import os
import re
import time
import unicodedata
import uuid
import zipfile
from pathlib import Path

import base64
import datetime
import json as _json

from flask import Blueprint, Response, jsonify, render_template, request, send_file
from markupsafe import Markup

from backend.services.pdf_service import PDFBusyError, PDFService
from backend.services.xlsx_service import build_findings_xlsx
from backend.services.auth_service import require_role
from backend.services.input_validation import meta_problem, sanitize_evidence
from backend.services.retention import cleanup_days, max_total_bytes
from backend.utils import drop_acknowledged_findings

_log = logging.getLogger(__name__)
reports_bp = Blueprint('reports', __name__)

# Initialize PDF service
pdf_service = PDFService()

# Directories
BASE_DIR = Path(__file__).resolve().parent.parent.parent
OUTPUT_DIR = BASE_DIR / "output"
OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

# Retention of the PDF copies kept in output/ (audit M12; Cloud Run's filesystem is RAM): after every write keep the
# newest OUTPUT_MAX_FILES files, at most OUTPUT_MAX_TOTAL_MB (env, default 1024) in total (oldest go first), and drop
# anything older than CLEANUP_DAYS (env, default 30, same reader as the startup cleanup; 0 = no age rule).
# The Library "Outputs" tab lists what is left.
OUTPUT_MAX_FILES = 200
OUTPUT_DEFAULT_MAX_TOTAL_MB = 1024
_STALE_TMP_SECONDS = 3600


def _write_output_atomic(directory: Path, name: str, data: bytes) -> Path:
    """Write ``data`` to ``directory/name`` via a temp file + os.replace (a reader never sees a half-written PDF)."""
    final = directory / name
    tmp = directory / f".tmp_{uuid.uuid4().hex}.pdf"
    try:
        tmp.write_bytes(data)
        os.replace(tmp, final)
    except BaseException:
        try:
            tmp.unlink()
        except OSError:
            pass
        raise
    return final


def enforce_output_retention(directory: Path, keep: Path | None = None, now: float | None = None) -> int:
    """Delete files older than CLEANUP_DAYS (0 = no age rule), then the oldest beyond the newest OUTPUT_MAX_FILES, then the
    oldest until the total is within OUTPUT_MAX_TOTAL_MB. ``keep`` is never deleted. Dot-files (``.gitkeep``) are left alone
    except stale ``.tmp_*`` leftovers. Best effort: never raises. Returns the number of files removed."""
    removed = 0
    now = time.time() if now is None else now
    try:
        entries = []  # (mtime, size, path)
        for f in directory.iterdir():
            try:
                if not f.is_file():
                    continue
                st = f.stat()
            except OSError:
                continue
            if f.name.startswith("."):
                if f.name.startswith(".tmp_") and now - st.st_mtime > _STALE_TMP_SECONDS:
                    try:
                        f.unlink()
                        removed += 1
                    except OSError:
                        pass
                continue
            entries.append((st.st_mtime, st.st_size, f))
        entries.sort(key=lambda e: e[0], reverse=True)  # newest first
        days = cleanup_days()
        max_age = days * 86400 if days > 0 else None
        survivors = []
        for index, (mtime, size, f) in enumerate(entries):
            is_keep = keep is not None and f == keep
            if not is_keep and (index >= OUTPUT_MAX_FILES or (max_age is not None and now - mtime > max_age)):
                try:
                    f.unlink()
                    removed += 1
                except OSError:
                    _log.warning("Could not delete old output file %s", f.name)
                    survivors.append((mtime, size, f))
            else:
                survivors.append((mtime, size, f))
        total = sum(size for _, size, _ in survivors)
        cap = max_total_bytes("OUTPUT_MAX_TOTAL_MB", OUTPUT_DEFAULT_MAX_TOTAL_MB)
        for mtime, size, f in reversed(survivors):  # oldest first
            if total <= cap:
                break
            if keep is not None and f == keep:
                continue
            try:
                f.unlink()
                removed += 1
                total -= size
            except OSError:
                _log.warning("Could not delete output file %s (size cap)", f.name)
    except Exception:  # noqa: BLE001 - retention must never fail a render
        _log.exception("Output retention failed")
    return removed


def _slug(s: str) -> str:
    """Normalise a string to an ASCII-safe URL slug component."""
    s = unicodedata.normalize('NFKD', s).encode('ascii', 'ignore').decode()
    s = re.sub(r'[^\w\s.\-]', '', s)
    s = re.sub(r'[\s_]+', '-', s).strip('-')
    return s


def _build_report_name(meta: dict) -> str:
    """Shared slug-building logic for filename helpers."""
    client = _slug(meta.get("client", "") or "")
    cloud = _slug(meta.get("cloud", "") or "")
    env_raw = meta.get("env", "") or ""
    env_slug = "-".join(_slug(v.strip()) for v in env_raw.split(",") if v.strip()) if env_raw else ""

    # report date: expected DD/MM/YYYY → convert to YYYY-MM-DD
    raw_date = meta.get("reportDate", "") or ""
    date_slug = ""
    try:
        parts = raw_date.strip().split("/")
        if len(parts) == 3:
            date_slug = f"{parts[2]}-{parts[1]}-{parts[0]}"
    except Exception:
        pass

    parts_list = [p for p in [client, cloud, env_slug, date_slug] if p]
    name = "-".join(parts_list) or "cspm_report"
    return name[:60].rstrip('-')  # max 60 chars; strip any trailing hyphen from truncation


def _build_pdf_filename(meta: dict) -> str:
    """Build a descriptive PDF download filename from report metadata."""
    return f"{_build_report_name(meta)}.pdf"


def _build_xlsx_filename(meta: dict) -> str:
    """Build a descriptive XLSX download filename from report metadata."""
    return f"{_build_report_name(meta)}.xlsx"


def _build_zip_filename(meta: dict) -> str:
    """Build a descriptive ZIP download filename from report metadata."""
    return f"{_build_report_name(meta)}.zip"


@reports_bp.route("/api/render-pdf", methods=["POST"])
@require_role("editor")
def api_render_pdf():
    """
    Accept JSON body with { html: "<full report html>", meta: {...} }
    Return the rendered PDF file.
    """
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({"error": "Request body must be a JSON object"}), 400
    html_content = data.get("html", "")
    meta = data.get("meta")
    if meta is None:
        meta = {}

    if not html_content or not isinstance(html_content, str):
        return jsonify({"error": "Missing 'html' field"}), 400
    problem = meta_problem(meta)
    if problem:
        return jsonify({"error": problem}), 400
    if len(html_content) > 20 * 1024 * 1024:
        return jsonify({"error": "HTML content too large (max 20 MB)"}), 413

    # Optional query params for timeline export — validate and log for auditing.
    # The cover-page version override is handled on the frontend before the HTML
    # is submitted, so these params serve as audit metadata only.
    product_id = request.args.get("productId")
    ver = request.args.get("ver")
    if product_id or ver:
        if not product_id or not ver:
            return jsonify({"error": "Both productId and ver are required together"}), 400
        if len(product_id) > 200 or len(ver) > 20:
            return jsonify({"error": "invalid productId or ver"}), 400
        if not re.fullmatch(r'[\w.\-]+', product_id):
            return jsonify({"error": "invalid productId"}), 400
        if not re.fullmatch(r'[\d.]+', ver):
            return jsonify({"error": "invalid ver"}), 400
        _log.info("render-pdf: timeline export productId=%s ver=%s", product_id, ver)

    try:
        pdf_bytes = pdf_service.render_pdf(html_content, meta)
    except PDFBusyError:
        return jsonify({"error": "PDF renderer is busy, try again in a minute"}), 503
    except Exception as e:
        _log.error("PDF rendering failed: %s", e, exc_info=True)
        return jsonify({"error": "PDF rendering failed"}), 500

    # Also keep a copy in output/ (atomic write, then retention). The response is streamed from memory, so a
    # retention sweep can never remove the file a download is reading.
    out_name = f"cspm_report_{uuid.uuid4().hex[:8]}.pdf"
    try:
        out_path = _write_output_atomic(OUTPUT_DIR, out_name, pdf_bytes)
        enforce_output_retention(OUTPUT_DIR, keep=out_path)
    except OSError:
        _log.exception("Could not store the PDF copy in output/")

    filename = _build_pdf_filename(meta)
    return send_file(
        io.BytesIO(pdf_bytes),
        mimetype="application/pdf",
        as_attachment=True,
        download_name=filename,
    )


# Heebo (OFL) embedded into the interactive export so the offline file looks the same on every computer.
# Same unicode ranges as frontend/src/styles/fonts.css; the woff2 files are the copies in static/fonts/.
_EXPORT_FONTS = (
    ("heebo-hebrew-wght-normal.woff2", "U+0307-0308, U+0590-05FF, U+200C-2010, U+20AA, U+25CC, U+FB1D-FB4F"),
    ("heebo-latin-wght-normal.woff2",
     "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, "
     "U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD"),
)


_font_css_cache: Markup | None = None


def _export_font_css() -> Markup:
    """@font-face rules with the Heebo files inlined as data: URLs (a missing file is skipped: system fonts then).
    Cached only when every file was read, so a missing file is retried on the next export."""
    global _font_css_cache
    if _font_css_cache is not None:
        return _font_css_cache
    fonts_dir = Path(__file__).resolve().parents[2] / "static" / "fonts"
    rules = []
    for name, unicode_range in _EXPORT_FONTS:
        try:
            data = base64.b64encode((fonts_dir / name).read_bytes()).decode("ascii")
        except OSError:
            _log.warning("Export font missing: %s (the interactive export falls back to system fonts)", name)
            continue
        rules.append(
            '@font-face{font-family:"Heebo";font-style:normal;font-weight:100 900;font-display:swap;'
            f'src:url(data:font/woff2;base64,{data}) format("woff2");unicode-range:{unicode_range};}}'
        )
    # Safe: built only from server-side constants and base64 text.
    css = Markup("".join(rules))
    if len(rules) == len(_EXPORT_FONTS):
        _font_css_cache = css
    return css


@reports_bp.route("/api/export/html", methods=["POST"])
@require_role("editor")
def api_export_html():
    """
    Accept a full report snapshot as a JSON body, render it into the
    interactive HTML export template, and return the rendered HTML as a
    downloadable attachment.

    Body size cap: 20 MB (enforced manually after reading; the global
    MAX_CONTENT_LENGTH of 50 MB acts as the hard outer limit).
    """
    raw = request.get_data()
    if len(raw) > 20 * 1024 * 1024:
        return jsonify({"error": "Request body too large (max 20 MB)"}), 413

    try:
        snapshot = _json.loads(raw)
    except (ValueError, TypeError):
        return jsonify({"error": "Request body must be valid JSON"}), 400

    if not isinstance(snapshot, dict):
        return jsonify({"error": "Request body must be a JSON object"}), 400

    # Validate meta BEFORE rendering: an object whose text fields are strings (audit L8).
    meta = snapshot.get("meta")
    if meta is None:
        meta = {}
    problem = meta_problem(meta)
    if problem:
        return jsonify({"error": problem}), 400

    # BL-23 defence in depth: acknowledged findings are hidden from customer-facing output.
    if isinstance(snapshot.get("findings"), list):
        snapshot["findings"] = drop_acknowledged_findings(snapshot["findings"])
        # Evidence is images only: anything but a png/jpeg/gif/webp base64 data URL is dropped (audit L10).
        sanitize_evidence(snapshot["findings"])

    # Derive a YYYY-MM-DD date string for the download filename.
    raw_date = (meta.get("reportDate") or "").strip()
    date_str = ""
    try:
        parts = raw_date.split("/")
        if len(parts) == 3 and all(p.isdigit() for p in parts):
            date_str = f"{parts[2]}-{parts[1]}-{parts[0]}"
    except Exception:
        pass
    if not date_str:
        date_str = datetime.date.today().isoformat()

    try:
        html = render_template(
            "interactive_export_template.html",
            report_data=snapshot,
            font_css=_export_font_css(),
        )
        return Response(
            html,
            mimetype="text/html",
            headers={
                "Content-Disposition": f'attachment; filename="report-{date_str}.html"'
            },
        )
    except Exception:
        _log.exception("HTML export failed")
        return jsonify({"error": "Export failed"}), 500


@reports_bp.route("/api/export/xlsx", methods=["POST"])
@require_role("editor")
def api_export_xlsx():
    """
    BL-40: accept { meta, findings } and return the findings as a formatted
    XLSX workbook (B.18 column set).  Acknowledged findings are dropped.

    Body size cap: 20 MB (matching /api/export/html).  Built in memory.
    """
    raw = request.get_data()
    if len(raw) > 20 * 1024 * 1024:
        return jsonify({"error": "Request body too large (max 20 MB)"}), 413

    try:
        data = _json.loads(raw)
    except (ValueError, TypeError):
        return jsonify({"error": "Request body must be valid JSON"}), 400
    if not isinstance(data, dict):
        return jsonify({"error": "Request body must be a JSON object"}), 400

    findings = data.get("findings")
    if not isinstance(findings, list):
        return jsonify({"error": "'findings' must be a list"}), 400
    findings = drop_acknowledged_findings([f for f in findings if isinstance(f, dict)])
    if not findings:
        return jsonify({"error": "No findings to export"}), 400

    meta = data.get("meta")
    if not isinstance(meta, dict):
        meta = {}
    # Coerce scalar meta values to str; ignore lists/dicts/None (filename building expects str).
    meta = {k: str(v) for k, v in meta.items()
            if isinstance(v, (str, int, float, bool))}

    try:
        xlsx_bytes = build_findings_xlsx(findings)
        filename = _build_xlsx_filename(meta)
    except Exception:
        _log.exception("XLSX export failed")
        return jsonify({"error": "Export failed"}), 500

    return Response(
        xlsx_bytes,
        mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@reports_bp.route("/api/export-zip", methods=["POST"])
@require_role("editor")
def api_export_zip():
    """
    Accept a JSON body with { html, meta, findings }, render a PDF from the
    HTML, then bundle the PDF and a findings JSON snapshot into a ZIP archive
    returned as a downloadable attachment.

    Body size cap: 20 MB (matching /api/export/html).
    Nothing is written to the server — the ZIP is built entirely in memory.
    """
    raw = request.get_data()
    if len(raw) > 20 * 1024 * 1024:
        return jsonify({"error": "Request body too large (max 20 MB)"}), 413

    try:
        data = _json.loads(raw)
    except (ValueError, TypeError):
        return jsonify({"error": "Request body must be valid JSON"}), 400

    if not isinstance(data, dict):
        return jsonify({"error": "Request body must be a JSON object"}), 400

    html_content = data.get("html", "")
    if not html_content:
        return jsonify({"error": "Missing or empty 'html' field"}), 400

    if not isinstance(html_content, str):
        return jsonify({"error": "'html' must be a string"}), 400
    meta = data.get("meta")
    if meta is None:
        meta = {}
    problem = meta_problem(meta)
    if problem:
        return jsonify({"error": problem}), 400
    findings = data.get("findings")
    if not isinstance(findings, list):
        findings = []
    # BL-23 defence in depth: acknowledged findings never leave in the bundle.
    findings = drop_acknowledged_findings(findings)

    # Render PDF
    try:
        pdf_bytes = pdf_service.render_pdf(html_content, meta)
    except PDFBusyError:
        return jsonify({"error": "PDF renderer is busy, try again in a minute"}), 503
    except Exception as e:
        _log.error("ZIP export: PDF rendering failed: %s", e, exc_info=True)
        return jsonify({"error": "PDF rendering failed"}), 500

    # Build findings JSON snapshot
    snapshot_json = _json.dumps(
        {"version": 1, "meta": meta, "findings": findings},
        ensure_ascii=False,
        indent=2,
    ).encode("utf-8")

    # Bundle into ZIP (in memory)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, mode="w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("report.pdf", pdf_bytes)
        zf.writestr("findings.json", snapshot_json)
    buf.seek(0)

    zip_filename = _build_zip_filename(meta)
    return Response(
        buf.read(),
        mimetype="application/zip",
        headers={
            "Content-Disposition": f'attachment; filename="{zip_filename}"',
        },
    )
