"""Low-level PDF operations built on PyMuPDF (CLAUDE.md §8)."""
import base64
import io
from dataclasses import dataclass
from typing import List, Tuple

import fitz  # PyMuPDF
from PIL import Image

from .config import settings


@dataclass
class TextBlock:
    bbox: Tuple[float, float, float, float]
    text: str


@dataclass
class Figure:
    bbox: Tuple[float, float, float, float]
    png: bytes
    kind: str  # FIGURE | CHART | DIAGRAM


def open_pdf(data: bytes) -> fitz.Document:
    return fitz.open(stream=data, filetype="pdf")


def page_indices(doc: fitz.Document, page_start: int | None, page_end: int | None) -> List[int]:
    """1-based inclusive range → 0-based page indices, clamped to the doc."""
    n = doc.page_count
    if page_start is None and page_end is None:
        return list(range(n))
    start = max(1, page_start or 1)
    end = min(n, page_end or n)
    if end < start:
        return []
    return list(range(start - 1, end))


def is_scanned(page: fitz.Page) -> bool:
    """Heuristic: near-zero extractable text → image-only/scanned page."""
    txt = page.get_text("text") or ""
    return len(txt.strip()) < settings.scanned_char_threshold


def get_text_blocks(page: fitz.Page) -> List[TextBlock]:
    raw = page.get_text("blocks") or []
    blocks: List[TextBlock] = []
    for b in raw:
        # block = (x0, y0, x1, y1, text, block_no, block_type)
        if len(b) >= 5 and isinstance(b[4], str) and b[4].strip():
            blocks.append(TextBlock(bbox=(b[0], b[1], b[2], b[3]), text=b[4]))
    return blocks


def reading_order_text(page: fitz.Page, blocks: List[TextBlock]) -> str:
    """
    Reconstruct reading order, handling multi-column layouts by clustering
    block x-centers into columns, then ordering top-to-bottom within each.
    """
    if not blocks:
        return ""

    page_width = page.rect.width
    centers = sorted((b.bbox[0] + b.bbox[2]) / 2 for b in blocks)

    # Detect a column split: largest gap between consecutive x-centers in the
    # middle third of the page suggests a two-column layout.
    split_x = None
    if len(centers) >= 4:
        best_gap, best_mid = 0.0, None
        for i in range(1, len(centers)):
            gap = centers[i] - centers[i - 1]
            mid = (centers[i] + centers[i - 1]) / 2
            if gap > best_gap and page_width * 0.30 < mid < page_width * 0.70:
                best_gap, best_mid = gap, mid
        if best_gap > page_width * 0.12:
            split_x = best_mid

    def col_of(b: TextBlock) -> int:
        if split_x is None:
            return 0
        cx = (b.bbox[0] + b.bbox[2]) / 2
        return 0 if cx < split_x else 1

    ordered = sorted(blocks, key=lambda b: (col_of(b), round(b.bbox[1], 1), b.bbox[0]))
    return "\n".join(b.text.strip() for b in ordered if b.text.strip())


def _rect_area(r: Tuple[float, float, float, float]) -> float:
    return max(0.0, r[2] - r[0]) * max(0.0, r[3] - r[1])


def _union(a, b):
    return (min(a[0], b[0]), min(a[1], b[1]), max(a[2], b[2]), max(a[3], b[3]))


def _near(a, b, gap: float) -> bool:
    return not (a[2] + gap < b[0] or b[2] + gap < a[0] or a[3] + gap < b[1] or b[3] + gap < a[1])


def render_region_png(page: fitz.Page, bbox, dpi: int) -> bytes:
    clip = fitz.Rect(*bbox)
    pix = page.get_pixmap(dpi=dpi, clip=clip, alpha=False)
    return pix.tobytes("png")


def render_page_png(page: fitz.Page, dpi: int | None = None) -> bytes:
    pix = page.get_pixmap(dpi=dpi or settings.render_dpi, alpha=False)
    return pix.tobytes("png")


def extract_figures(page: fitz.Page) -> List[Figure]:
    """
    Pull embedded raster images AND detect vector-drawing regions (charts /
    diagrams) by clustering drawing rects. Each figure is cropped to PNG.
    """
    figures: List[Figure] = []
    page_rect = page.rect
    header_cut = page_rect.y0 + page_rect.height * 0.12  # ignore top header band

    # 1) Embedded raster images, rendered at their displayed position.
    seen_xrefs = set()
    for img in page.get_images(full=True):
        xref = img[0]
        if xref in seen_xrefs:
            continue
        seen_xrefs.add(xref)
        try:
            rects = page.get_image_rects(xref)
        except Exception:
            rects = []
        for r in rects:
            bbox = (r.x0, r.y0, r.x1, r.y1)
            if _rect_area(bbox) < 2500:  # ~50x50pt min
                continue
            try:
                png = render_region_png(page, bbox, settings.render_dpi)
                figures.append(Figure(bbox=bbox, png=png, kind="FIGURE"))
            except Exception:
                continue

    # 2) Vector drawings → cluster into chart/diagram regions.
    #
    # Charts are made of many small primitives (bars, gridlines, axes, legend
    # swatches). We keep those primitives but discard page-structure drawings
    # that would pollute clusters: full-width rules / header bars, the tall
    # column-divider line, and the top header band. Then we cluster what's left
    # by proximity and keep dense, substantially-sized clusters.
    try:
        drawings = page.get_drawings()
    except Exception:
        drawings = []

    pw, ph = page_rect.width, page_rect.height
    rects = []
    for d in drawings:
        r = d.get("rect")
        if r is None:
            continue
        bbox = (r.x0, r.y0, r.x1, r.y1)
        w, h = bbox[2] - bbox[0], bbox[3] - bbox[1]
        if bbox[3] < header_cut:
            continue  # page header band
        if w >= pw * 0.55 or h >= ph * 0.40:
            continue  # full-width rule / column divider / page-spanning line
        if w < 2 and h < 2:
            continue  # dots / noise
        rects.append(bbox)

    # greedy proximity clustering (gap tuned to merge chart bars + legend)
    clusters: List[list] = []
    for r in rects:
        placed = False
        for c in clusters:
            if _near(c[0], r, gap=36):
                c[0] = _union(c[0], r)
                c[1] += 1
                placed = True
                break
        if not placed:
            clusters.append([r, 1])

    # Fixpoint merge of overlapping/adjacent clusters (greedy pass leaves some).
    merged = True
    while merged:
        merged = False
        for i in range(len(clusters)):
            for j in range(i + 1, len(clusters)):
                if _near(clusters[i][0], clusters[j][0], gap=8):
                    clusters[i][0] = _union(clusters[i][0], clusters[j][0])
                    clusters[i][1] += clusters[j][1]
                    clusters.pop(j)
                    merged = True
                    break
            if merged:
                break

    page_area = _rect_area((page_rect.x0, page_rect.y0, page_rect.x1, page_rect.y1))
    for bbox, count in clusters:
        w, h = bbox[2] - bbox[0], bbox[3] - bbox[1]
        # a real figure: sizable, made of several primitives, not the whole page
        if w >= 80 and h >= 55 and count >= 5 and _rect_area(bbox) < page_area * 0.85:
            # pad the crop a little so labels/axes aren't clipped
            pad = 6
            padded = (
                max(page_rect.x0, bbox[0] - pad),
                max(page_rect.y0, bbox[1] - pad),
                min(page_rect.x1, bbox[2] + pad),
                min(page_rect.y1, bbox[3] + pad),
            )
            try:
                png = render_region_png(page, padded, settings.render_dpi)
                figures.append(Figure(bbox=padded, png=png, kind="CHART"))
            except Exception:
                continue

    return figures


def png_to_b64(png: bytes) -> str:
    return base64.b64encode(png).decode("ascii")


def prepare_llm_image(png: bytes, max_side: int | None = None) -> str:
    """
    Resize a page image for the vision LLM so both dimensions are multiples of
    56 px, with the long side capped. This sidesteps a qwen2.5-VL vision assert
    (GGML_ASSERT on the patch grid) seen in some Ollama builds, and keeps
    inference fast. Returns base64 PNG.
    """
    cap = max_side or settings.llm_image_max_side
    img = Image.open(io.BytesIO(png)).convert("RGB")
    w, h = img.size
    scale = min(1.0, cap / max(w, h))
    w, h = int(w * scale), int(h * scale)
    w = max(56, (w // 56) * 56)
    h = max(56, (h // 56) * 56)
    img = img.resize((w, h))
    out = io.BytesIO()
    img.save(out, format="PNG")
    return base64.b64encode(out.getvalue()).decode("ascii")
