"""QR image generation for the pharmacy public price list.

Keeping it in one place means the authenticated dashboard QR and the public QR
share the same encoding, size and quiet-zone rules.
"""

from __future__ import annotations

import io


def qr_png(data: str, size: int = 512) -> bytes:
    """PNG bytes for `data`, square and printer-friendly (size clamps to 128..1024)."""
    payload = (data or "").strip()
    if not payload:
        raise ValueError("Nothing to encode.")
    size = max(128, min(int(size or 512), 1024))

    import qrcode

    qr = qrcode.QRCode(
        version=None,
        error_correction=qrcode.constants.ERROR_CORRECT_M,
        box_size=10,
        border=2,
    )
    qr.add_data(payload)
    qr.make(fit=True)
    img = qr.make_image(fill_color="#111827", back_color="#ffffff").convert("RGB")

    from PIL import Image

    resample = getattr(Image, "Resampling", Image).NEAREST
    img = img.resize((size, size), resample)
    buf = io.BytesIO()
    img.save(buf, format="PNG", optimize=True)
    return buf.getvalue()
