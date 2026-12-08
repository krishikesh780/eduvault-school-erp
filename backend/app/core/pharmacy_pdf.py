"""Supplier bill PDF -> structured rows.

Distributor bills come in dozens of layouts, so extraction is layered and every
result is *draft* data: the UI always shows a review grid and the store confirms
before anything touches stock.

1. `pdfplumber` table extraction (best for GST invoices with ruled tables).
2. `pypdf` / PyMuPDF plain text + the platform AI provider (JSON mode).
3. A conservative text-line heuristic (name · batch · expiry · qty · rate · mrp).

Nothing here writes to the database and nothing here trusts the file: callers
must cap size/type before calling and persist the rows through the review API.
"""

from __future__ import annotations

import io
import json
import re
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

ROW_KEYS = (
    "name",
    "brand",
    "pack_size",
    "batch_no",
    "expiry",
    "qty",
    "free_qty",
    "purchase_rate",
    "mrp",
    "gst_rate",
)

_HEADER_MAP: Dict[str, str] = {
    "product": "name",
    "product name": "name",
    "description": "name",
    "item": "name",
    "item name": "name",
    "particulars": "name",
    "medicine": "name",
    "medicine name": "name",
    "drug": "name",
    "brand": "brand",
    "company": "brand",
    "manufacturer": "brand",
    "mfr": "brand",
    "mfg": "brand",
    "pack": "pack_size",
    "packing": "pack_size",
    "pack size": "pack_size",
    "unit": "pack_size",
    "batch": "batch_no",
    "batch no": "batch_no",
    "batch no.": "batch_no",
    "b.no": "batch_no",
    "b no": "batch_no",
    "exp": "expiry",
    "expiry": "expiry",
    "exp date": "expiry",
    "expiry date": "expiry",
    "exp.": "expiry",
    "qty": "qty",
    "quantity": "qty",
    "billed qty": "qty",
    "free": "free_qty",
    "free qty": "free_qty",
    "scheme": "free_qty",
    "rate": "purchase_rate",
    "purchase rate": "purchase_rate",
    "p.rate": "purchase_rate",
    "ptr": "purchase_rate",
    "cost": "purchase_rate",
    "mrp": "mrp",
    "gst": "gst_rate",
    "gst %": "gst_rate",
    "tax": "gst_rate",
    "tax %": "gst_rate",
}

_EXPIRY_RE = re.compile(r"(?<!\d)((?:0?[1-9]|1[0-2])\s*[/.-]\s*(?:20)?\d{2}|(?:20)?\d{2}\s*[/.-]\s*(?:0?[1-9]|1[0-2]))(?!\d)")
_MONEY_RE = re.compile(r"(?<![\d.])(\d{1,5}(?:,\d{2,3})*(?:\.\d{1,2})?|\d+\.\d{1,2})(?![\d.])")


def _clean(value: Any) -> str:
    return re.sub(r"\s+", " ", str(value or "")).strip()


def normalize_expiry(value: Any) -> str:
    """'12/27', 'Dec-2027', '2027-12' → '2027-12'; unknown → ''."""
    raw = _clean(value)
    if not raw:
        return ""
    m = re.search(r"(20\d{2})[-/. ]?(\d{1,2})", raw)
    if m and 1 <= int(m.group(2)) <= 12:
        return f"{m.group(1)}-{int(m.group(2)):02d}"
    m = re.search(r"(\d{1,2})[-/. ]?(20\d{2})", raw)
    if m and 1 <= int(m.group(1)) <= 12:
        return f"{m.group(2)}-{int(m.group(1)):02d}"
    m = re.search(r"(\d{1,2})[-/.](\d{2})(?!\d)", raw)
    if m and 1 <= int(m.group(1)) <= 12:
        return f"20{m.group(2)}-{int(m.group(1)):02d}"
    months = {
        "jan": 1, "feb": 2, "mar": 3, "apr": 4, "may": 5, "jun": 6,
        "jul": 7, "aug": 8, "sep": 9, "oct": 10, "nov": 11, "dec": 12,
    }
    m = re.search(r"([a-zA-Z]{3})[a-z]*[-/. ]?(20\d{2}|\d{2})", raw)
    if m and m.group(1).lower() in months:
        year = m.group(2)
        year = year if len(year) == 4 else f"20{year}"
        return f"{year}-{months[m.group(1).lower()]:02d}"
    return ""


def _to_float(value: Any) -> float:
    raw = _clean(value).replace("₹", "").replace("rs.", "").replace("rs", "")
    raw = raw.replace(",", "")
    m = re.search(r"-?\d+(?:\.\d+)?", raw)
    try:
        return round(float(m.group(0)), 2) if m else 0.0
    except (TypeError, ValueError):
        return 0.0


def _to_int(value: Any) -> int:
    return int(round(_to_float(value)))


def normalize_row(raw: Dict[str, Any]) -> Dict[str, Any]:
    """One review-grid row, all money in rupees (the API stores paise)."""
    row = {
        "name": _clean(raw.get("name"))[:200],
        "brand": _clean(raw.get("brand"))[:160],
        "pack_size": _clean(raw.get("pack_size"))[:60],
        "batch_no": _clean(raw.get("batch_no"))[:60],
        "expiry": normalize_expiry(raw.get("expiry")),
        "qty": max(0, _to_int(raw.get("qty"))),
        "free_qty": max(0, _to_int(raw.get("free_qty"))),
        "purchase_rate": max(0.0, _to_float(raw.get("purchase_rate"))),
        "mrp": max(0.0, _to_float(raw.get("mrp"))),
        "gst_rate": max(0, min(28, _to_int(raw.get("gst_rate")))),
    }
    if not row["gst_rate"]:
        row["gst_rate"] = 12
    amount = row["qty"] * row["purchase_rate"]
    row["amount"] = round(amount, 2)
    return row


def _rows_are_useful(rows: List[Dict[str, Any]]) -> bool:
    usable = [r for r in rows if r["name"] and (r["qty"] or r["purchase_rate"] or r["batch_no"])]
    return len(usable) >= 1


# --------------------------------------------------------------------------
# Layer 0 — raw text
# --------------------------------------------------------------------------

def pdf_text(data: bytes) -> str:
    """Plain text from the PDF. PyMuPDF first (fast, tolerant), pypdf fallback."""
    try:
        import fitz  # PyMuPDF

        doc = fitz.open(stream=data, filetype="pdf")
        try:
            return "\n".join(page.get_text("text") for page in doc)
        finally:
            doc.close()
    except Exception:  # noqa: BLE001 - fall through to pypdf
        pass
    try:
        from pypdf import PdfReader

        reader = PdfReader(io.BytesIO(data))
        return "\n".join((page.extract_text() or "") for page in reader.pages)
    except Exception:  # noqa: BLE001
        return ""


# --------------------------------------------------------------------------
# Layer 1 — ruled tables
# --------------------------------------------------------------------------

def _map_header(cells: List[str]) -> Dict[int, str]:
    mapping: Dict[int, str] = {}
    for index, cell in enumerate(cells):
        key = _HEADER_MAP.get(_clean(cell).lower().strip(" .:"))
        if key and key not in mapping.values():
            mapping[index] = key
    return mapping


def _rows_from_tables(tables: List[List[List[Any]]]) -> List[Dict[str, Any]]:
    rows: List[Dict[str, Any]] = []
    for table in tables or []:
        if not table or len(table) < 2:
            continue
        header_idx = -1
        mapping: Dict[int, str] = {}
        for i, cells in enumerate(table[:5]):
            candidate = _map_header([_clean(c) for c in (cells or [])])
            if "name" in candidate.values() and len(candidate) >= 3:
                header_idx, mapping = i, candidate
                break
        if header_idx < 0:
            continue
        for cells in table[header_idx + 1:]:
            values = [_clean(c) for c in (cells or [])]
            if not any(values):
                continue
            raw = {key: values[idx] for idx, key in mapping.items() if idx < len(values)}
            row = normalize_row(raw)
            if row["name"] and row["qty"] >= 0 and (row["qty"] or row["purchase_rate"]):
                rows.append(row)
    return rows


def _table_rows(data: bytes) -> List[Dict[str, Any]]:
    try:
        import pdfplumber

        with pdfplumber.open(io.BytesIO(data)) as pdf:
            tables = []
            for page in pdf.pages[:8]:
                try:
                    tables.extend(page.extract_tables() or [])
                except Exception:  # noqa: BLE001 - one broken page must not kill the bill
                    continue
        return _rows_from_tables(tables)
    except Exception:  # noqa: BLE001
        return []


# --------------------------------------------------------------------------
# Layer 2 — AI structuring
# --------------------------------------------------------------------------

_AI_SYSTEM = (
    "You extract pharmacy purchase bills. Reply with JSON only, no prose. "
    "Never invent rows: if a value is missing return an empty string or 0."
)

_AI_PROMPT = """Read this supplier bill text and return JSON:
{{
  "supplier_name": "",
  "bill_no": "",
  "bill_date": "YYYY-MM-DD",
  "items": [
    {{"name": "", "brand": "", "pack_size": "", "batch_no": "",
      "expiry": "YYYY-MM", "qty": 0, "free_qty": 0,
      "purchase_rate": 0, "mrp": 0, "gst_rate": 12}}
  ]
}}
Rules: rates and mrp are per unit in rupees, expiry is YYYY-MM,
skip totals/tax/discount summary lines, keep the product name exactly as printed.

BILL TEXT:
{text}
"""


async def _ai_rows(text: str, ai: Optional[Tuple[str, str, str]]) -> Tuple[List[Dict[str, Any]], Dict[str, Any], str]:
    if not ai or not text.strip():
        return [], {}, ""
    api_key, base_url, model = ai
    from app.core.ai_site import _extract_json, call_ai

    excerpt = text[:14000]
    try:
        raw = await call_ai(
            api_key,
            base_url,
            model,
            _AI_PROMPT.format(text=excerpt),
            timeout=120.0,
            max_tokens=6000,
            system=_AI_SYSTEM,
        )
    except Exception as exc:  # noqa: BLE001 - AI is optional, local layers already ran
        return [], {}, f"AI extraction failed: {exc}"[:300]
    data = _extract_json(raw)
    items = data.get("items") if isinstance(data.get("items"), list) else []
    rows = [normalize_row(item) for item in items if isinstance(item, dict)]
    header = {
        "supplier_name": _clean(data.get("supplier_name"))[:200],
        "bill_no": _clean(data.get("bill_no"))[:80],
        "bill_date": _clean(data.get("bill_date"))[:10],
    }
    return rows, header, ""


# --------------------------------------------------------------------------
# Layer 3 — conservative text heuristic
# --------------------------------------------------------------------------

_LINE_SKIP = re.compile(
    r"\b(total|subtotal|sub total|gst|cgst|sgst|igst|round off|discount|amount payable|balance|grand total)\b",
    re.IGNORECASE,
)


def _rows_from_text(text: str) -> List[Dict[str, Any]]:
    rows: List[Dict[str, Any]] = []
    for line in (text or "").splitlines():
        line = _clean(line)
        if len(line) < 12 or _LINE_SKIP.search(line):
            continue
        exp = _EXPIRY_RE.search(line)
        numbers = _MONEY_RE.findall(line)
        if not exp or len(numbers) < 3:
            continue
        batch = ""
        head = line[: exp.start()]
        m = re.search(r"\b([A-Z0-9]{2,12})\s*$", head.strip(), re.IGNORECASE)
        if m and not m.group(1).isdigit():
            batch = m.group(1)
            head = head[: m.start()]
        name = _clean(re.sub(r"[|\t]+", " ", head)).strip(" -:")
        name = re.split(r"\s{3,}", name)[0]
        if len(name) < 3:
            continue
        floats = [_to_float(n) for n in numbers]
        row = normalize_row(
            {
                "name": name,
                "batch_no": batch,
                "expiry": exp.group(1),
                # Invoice columns end the line as … qty · rate · mrp (or qty ·
                # rate · discount · mrp). Taking from the end avoids the batch
                # code / strength / expiry digits that also look like numbers.
                "qty": max(0, int(floats[-3])),
                "purchase_rate": floats[-2] if len(floats) >= 2 else 0,
                "mrp": floats[-1] if floats else 0,
            }
        )
        if row["name"]:
            rows.append(row)
    return rows


# --------------------------------------------------------------------------
# Public entry point
# --------------------------------------------------------------------------

async def extract_bill(
    data: bytes,
    filename: str = "",
    ai: Optional[Tuple[str, str, str]] = None,
) -> Dict[str, Any]:
    """Extract draft rows. Always returns; `rows` may be empty (manual entry)."""
    text = pdf_text(data)
    header: Dict[str, Any] = {}
    warning = ""

    rows = _table_rows(data)
    provider = "table"

    if not _rows_are_useful(rows):
        heuristic = _rows_from_text(text)
        ai_rows, ai_header, ai_error = await _ai_rows(text, ai)
        warning = ai_error
        if _rows_are_useful(ai_rows):
            rows, provider = ai_rows, "ai"
            header = {k: v for k, v in ai_header.items() if v}
        elif _rows_are_useful(heuristic):
            rows, provider = heuristic, "text"

    if not rows:
        warning = warning or (
            "Could not read table rows from this PDF. Fill the grid manually or paste CSV."
            if not text.strip()
            else "No confident rows found — review the grid, add missing lines, then save."
        )

    return {
        "filename": filename,
        "provider": provider if rows else "none",
        "rows": rows,
        "header": header,
        "warning": warning,
        "text_chars": len(text),
        "extracted_at": datetime.now(timezone.utc).isoformat(),
    }


def dumps_rows(rows: List[Dict[str, Any]]) -> str:
    return json.dumps(rows, ensure_ascii=False)


def loads_rows(raw: Optional[str]) -> List[Dict[str, Any]]:
    try:
        data = json.loads(raw or "[]")
    except (TypeError, ValueError):
        return []
    return [row for row in data if isinstance(row, dict)] if isinstance(data, list) else []


__all__ = [
    "ROW_KEYS",
    "dumps_rows",
    "extract_bill",
    "loads_rows",
    "normalize_expiry",
    "normalize_row",
    "pdf_text",
]
