"""Marg ERP / CSV / Excel stock import -> normalized rows.

Marg's stock report exports the medicine master with batch, expiry, quantity,
PTR (purchase rate) and MRP. The columns are mapped by header alias so a
re-ordered export still parses, and every value is normalised through the same
`normalize_row` used by the PDF path (money in rupees, expiry as YYYY-MM).

This module only parses; it never writes. The caller owns size/type checks and
persists rows through the import API (auto-commit for bulk stock uploads).
"""

from __future__ import annotations

import csv as _csv
import io
import re
from typing import Any, Dict, List, Tuple

from app.core.pharmacy_pdf import normalize_row

SPREADSHEET_HEADER_MAP: Dict[str, str] = {
    # name
    "item name": "name", "item": "name", "product": "name", "product name": "name",
    "productname": "name", "itemname": "name", "medicine": "name", "medicine name": "name",
    "drug": "name", "description": "name", "particulars": "name", "name": "name",
    # generic / salt name (hospital disclosure)
    "generic": "generic_name", "generic name": "generic_name", "generic_name": "generic_name",
    "salt": "generic_name", "salt name": "generic_name", "composition": "generic_name",
    # brand / manufacturer
    "brand": "brand", "company": "brand", "manufacturer": "brand", "mfr": "brand",
    "mfg": "brand", "manufacturer name": "brand", "company name": "brand",
    # pack
    "pack": "pack_size", "packing": "pack_size", "pack size": "pack_size",
    "packsize": "pack_size", "unit": "pack_size",
    # batch
    "batch": "batch_no", "batch no": "batch_no", "batch no.": "batch_no",
    "batchno": "batch_no", "batch number": "batch_no", "b.no": "batch_no", "b no": "batch_no",
    # expiry
    "exp": "expiry", "expiry": "expiry", "exp date": "expiry", "expiry date": "expiry",
    "exp.": "expiry", "expdate": "expiry",
    # quantity
    "qty": "qty", "quantity": "qty", "stock": "qty", "closing qty": "qty",
    "closing stock": "qty", "available": "qty", "available qty": "qty", "balance": "qty",
    "current stock": "qty", "stock qty": "qty", "qty in hand": "qty", "closing": "qty",
    # free / scheme
    "free": "free_qty", "free qty": "free_qty", "scheme": "free_qty",
    # purchase rate (PTR)
    "rate": "purchase_rate", "purchase rate": "purchase_rate", "p.rate": "purchase_rate",
    "ptr": "purchase_rate", "cost": "purchase_rate", "cost price": "purchase_rate",
    "purchase price": "purchase_rate", "net rate": "purchase_rate", "buying rate": "purchase_rate",
    "purchase": "purchase_rate",
    # mrp / consumer price
    "mrp": "mrp", "mrp rate": "mrp", "sale rate": "mrp", "pts": "mrp", "selling rate": "mrp",
    "ptc": "mrp",
    # gst
    "gst": "gst_rate", "gst %": "gst_rate", "gst%": "gst_rate", "tax": "gst_rate",
    "tax %": "gst_rate", "tax%": "gst_rate", "gst rate": "gst_rate",
}

MARG_EXTS = (".csv", ".xlsx")


def _clean(value: Any) -> str:
    return re.sub(r"\s+", " ", str(value or "")).strip()


def _norm_header(value: Any) -> str:
    return _clean(value).lower().strip(" .:")


def _map_headers(cells: List[Any]) -> Dict[int, str]:
    mapping: Dict[int, str] = {}
    for idx, cell in enumerate(cells or []):
        key = SPREADSHEET_HEADER_MAP.get(_norm_header(cell))
        if key and key not in mapping.values():
            mapping[idx] = key
    return mapping


def _best_header(rows: List[List[Any]]) -> Tuple[int, Dict[int, str]]:
    best_idx, best_score, best_map = 0, -1, {}
    for i, cells in enumerate(rows[:8]):
        mapping = _map_headers(cells)
        score = len(mapping)
        if "name" in mapping.values():
            score += 5
        if score > best_score:
            best_idx, best_score, best_map = i, score, mapping
    return best_idx, best_map


def _rows_from(header_cells: List[Any], data_rows: List[List[Any]]) -> List[Dict[str, Any]]:
    mapping = _map_headers(header_cells)
    rows: List[Dict[str, Any]] = []
    for cells in data_rows:
        if not any(_clean(c) for c in cells):
            continue
        raw = {key: cells[idx] for idx, key in mapping.items() if idx < len(cells)}
        row = normalize_row(raw)
        row["generic_name"] = _clean(raw.get("generic_name"))[:200]
        if row["name"] and (row["qty"] or row["batch_no"] or row["purchase_rate"] or row["mrp"]):
            rows.append(row)
    return rows


def _sniff_delimiter(sample: str) -> str:
    first = (sample.splitlines() or [""])[0]
    for delim in ("|", "\t", ";"):
        if delim in first:
            return delim
    return ","


def parse_csv(data: bytes) -> List[Dict[str, Any]]:
    text = data.decode("utf-8-sig", errors="replace")
    delim = _sniff_delimiter(text)
    reader = _csv.reader(io.StringIO(text), delimiter=delim)
    grid = [list(row) for row in reader]
    if not grid:
        return []
    header_idx, _mapping = _best_header(grid)
    return _rows_from(grid[header_idx], grid[header_idx + 1:])


def parse_xlsx(data: bytes) -> List[Dict[str, Any]]:
    import openpyxl  # optional-heavy dependency, loaded on demand

    wb = openpyxl.load_workbook(io.BytesIO(data), read_only=True, data_only=True)
    try:
        ws = wb.active
        grid = [list(row) for row in ws.iter_rows(values_only=True)]
    finally:
        wb.close()
    if not grid:
        return []
    header_idx, _mapping = _best_header(grid)
    return _rows_from(grid[header_idx], grid[header_idx + 1:])


def parse_spreadsheet(data: bytes, filename: str = "") -> Dict[str, Any]:
    """Dispatch by extension and return `{"rows": [...], "provider": "marg"}`."""
    suffix = ("." + filename.rsplit(".", 1)[-1].lower()) if "." in filename else ""
    if suffix == ".csv":
        rows = parse_csv(data)
    elif suffix == ".xlsx":
        rows = parse_xlsx(data)
    else:
        raise ValueError(f"Unsupported spreadsheet type: {suffix or 'unknown'}")
    return {"rows": rows, "provider": "marg"}


__all__ = ["MARG_EXTS", "parse_spreadsheet", "parse_csv", "parse_xlsx"]
