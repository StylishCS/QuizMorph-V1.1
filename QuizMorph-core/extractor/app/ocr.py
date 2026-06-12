"""Optional OCR for scanned pages (CLAUDE.md §8 step 3).

Engines are imported lazily so the service runs fine without them installed.
Order of preference: PaddleOCR → pytesseract → give up (return "").
"""
import io
import logging
from typing import Optional

from .config import settings

log = logging.getLogger("extractor.ocr")

_paddle = None
_paddle_failed = False


def _get_paddle():
    global _paddle, _paddle_failed
    if _paddle is not None or _paddle_failed:
        return _paddle
    try:
        from paddleocr import PaddleOCR

        _paddle = PaddleOCR(use_angle_cls=True, lang="en", show_log=False)
        log.info("PaddleOCR initialized")
    except Exception as e:  # not installed or failed to load
        log.warning("PaddleOCR unavailable: %s", e)
        _paddle_failed = True
        _paddle = None
    return _paddle


def _paddle_ocr(png: bytes) -> Optional[str]:
    engine = _get_paddle()
    if engine is None:
        return None
    try:
        import numpy as np
        from PIL import Image

        img = Image.open(io.BytesIO(png)).convert("RGB")
        result = engine.ocr(np.array(img), cls=True)
        lines = []
        for block in result or []:
            for line in block or []:
                txt = line[1][0] if line and len(line) > 1 else None
                if txt:
                    lines.append(txt)
        return "\n".join(lines)
    except Exception as e:
        log.warning("PaddleOCR failed: %s", e)
        return None


def _tesseract_ocr(png: bytes) -> Optional[str]:
    try:
        import pytesseract
        from PIL import Image

        img = Image.open(io.BytesIO(png)).convert("RGB")
        return pytesseract.image_to_string(img)
    except Exception as e:
        log.warning("pytesseract unavailable/failed: %s", e)
        return None


def ocr_page_png(png: bytes) -> str:
    """Run the best available OCR engine on a rendered page image."""
    if settings.ocr_mode == "off":
        return ""
    text = _paddle_ocr(png)
    if text is None:
        text = _tesseract_ocr(png)
    return text or ""
