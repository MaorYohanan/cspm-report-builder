"""Small, dependency-free validators for client-supplied report data (security audit L8, L9, L10).

Pure functions: no Flask, no database. Routes call them BEFORE storing or rendering anything.
"""

from __future__ import annotations

import re
from typing import Any

# Same rule as the browser's isValidDataUrl (frontend/src/lib/report/evidenceImage.ts). svg+xml stays allowed so saved
# evidence is never lost: every consumer shows evidence through <img>, where SVG script does not run.
_EVIDENCE_RE = re.compile(r"data:image/(?:png|jpe?g|gif|webp|svg\+xml);base64,[A-Za-z0-9+/]+=*")

# meta keys the PDF header/footer, the interactive export and the download file name read as text.
META_TEXT_KEYS = (
    "client", "cloud", "env", "reportDate", "consultant", "teamName", "footerText", "reportRisk", "reportVersion",
)


def is_valid_evidence_url(value: Any) -> bool:
    """True only for a ``data:image/(png|jpeg|gif|webp|svg+xml);base64,...`` string."""
    return isinstance(value, str) and bool(value) and _EVIDENCE_RE.fullmatch(value) is not None


def sanitize_evidence(findings: Any) -> int:
    """Drop every evidence entry that is not a valid image data URL, in place. Returns how many entries were dropped.

    A finding whose ``evidence`` key is present but not a list loses the key's content (becomes ``[]``).
    Non-dict findings are left untouched (the callers skip them already).
    """
    dropped = 0
    if not isinstance(findings, list):
        return dropped
    for f in findings:
        if not isinstance(f, dict) or "evidence" not in f:
            continue
        ev = f["evidence"]
        if not isinstance(ev, list):
            if ev not in (None, []):
                dropped += 1
            f["evidence"] = []
            continue
        kept = [e for e in ev if is_valid_evidence_url(e)]
        dropped += len(ev) - len(kept)
        if len(kept) != len(ev):
            f["evidence"] = kept
    return dropped


def meta_problem(meta: Any) -> str | None:
    """None when ``meta`` is acceptable for rendering, else a short message (answer 400).

    ``meta`` must be a JSON object, and each of the text keys the renderers read must be a string when present
    (null / missing is fine). Other keys are not inspected.
    """
    if not isinstance(meta, dict):
        return "meta must be an object"
    for key in META_TEXT_KEYS:
        value = meta.get(key)
        if value is not None and not isinstance(value, str):
            return f"meta.{key} must be a string"
    return None


def clean_severity(value: Any, default: str = "medium") -> str:
    """Severity as stored in the ``findings.severity`` column (String(20)): lower-case, stripped, at most 20 chars."""
    text = str(value if value is not None else "").strip().lower()[:20]
    return text or default
