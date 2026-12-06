"""Reads ONE downloaded file for `check-phase7-live.mjs` and prints a JSON summary. Run it as `python -I p7_inspect.py <kind> <path>` (isolated mode: the
downloaded file is untrusted data, nothing next to it is imported).

  pdf  <path>   {ok, header, pages, chars, text, heading: {...}}      text per page joined with "\n\f\n" (PyMuPDF)
  zip  <path>   {ok, names, findings, meta, reportPdfHeader, reportPdfBytes}
  xlsx <path>   {ok, zipSignature, sheet, header, rows, titles}        (openpyxl, read-only)
"""
from __future__ import annotations

import json
import sys
import zipfile


def pdf(path: str) -> dict:
    import pymupdf  # PyMuPDF (requirements-dev.txt)

    with open(path, "rb") as fh:
        head = fh.read(8)
    doc = pymupdf.open(path)
    pages = [p.get_text() for p in doc]
    text = "\n\f\n".join(pages)
    return {"ok": True, "header": head.decode("latin-1"), "pages": len(pages), "chars": len(text), "text": text, "size": [round(doc[0].rect.width), round(doc[0].rect.height)] if len(doc) else None}


def zipinfo(path: str) -> dict:
    with zipfile.ZipFile(path) as z:
        names = z.namelist()
        out: dict = {"ok": True, "names": names}
        if "findings.json" in names:
            data = json.loads(z.read("findings.json").decode("utf-8"))
            out["findings"] = data.get("findings")
            out["meta"] = data.get("meta")
            out["jsonKeys"] = sorted(data.keys())
        if "report.pdf" in names:
            raw = z.read("report.pdf")
            out["reportPdfHeader"] = raw[:5].decode("latin-1")
            out["reportPdfBytes"] = len(raw)
        return out


def xlsx(path: str) -> dict:
    from openpyxl import load_workbook

    with open(path, "rb") as fh:
        sig = fh.read(4)
    wb = load_workbook(path, read_only=True)
    ws = wb.active
    rows = list(ws.iter_rows(values_only=True))
    header = [str(c) if c is not None else "" for c in (rows[0] if rows else [])]
    body = rows[1:]
    return {"ok": True, "zipSignature": sig.hex(), "sheet": ws.title, "header": header, "rows": len(body), "titles": [" | ".join(str(c) for c in r if c is not None) for r in body]}


if __name__ == "__main__":
    kind, path = sys.argv[1], sys.argv[2]
    try:
        result = {"pdf": pdf, "zip": zipinfo, "xlsx": xlsx}[kind](path)
    except Exception as e:  # noqa: BLE001  (the caller prints the reason)
        result = {"ok": False, "error": f"{type(e).__name__}: {e}"}
    sys.stdout.reconfigure(encoding="utf-8")
    print(json.dumps(result, ensure_ascii=False))
