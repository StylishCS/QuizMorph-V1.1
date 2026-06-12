"""Extraction orchestration (CLAUDE.md §8).

Per-page pipeline: classify → text+OCR fuse → figures → vision-LLM structuring.
Pages are processed CONCURRENTLY (bounded by settings.extract_concurrency) and
the results merged in page order, so global passage/question/asset ordering is
deterministic regardless of completion order.

`extract_document_stream` is an async generator that yields NDJSON-ready dict
events: many `{"type":"progress", ...}` as pages start/finish, then a single
final `{"type":"result", ...}`. A failure on one page yields nothing for that
page and never crashes the whole job.
"""
import asyncio
import logging
import re
from collections import defaultdict
from dataclasses import dataclass
from typing import AsyncIterator, Optional

from .config import settings
from . import pdf_utils as pdf
from .ocr import ocr_page_png
from .llm import structure_page
from .schemas import (
    OutAsset,
    OutPassage,
    OutQuestion,
    Option,
    LLMPageResult,
    QUESTION_TYPES,
)

log = logging.getLogger("extractor.extract")


# ── LLM-output normalization (repair common deviations before validation) ──

def _normalize_passage(p) -> Optional[dict]:
    """A passage may arrive as a bare string or as an object."""
    if isinstance(p, str):
        return {"text": p}
    if isinstance(p, dict):
        return {"text": p.get("text") or p.get("passage") or p.get("content") or ""}
    return None


def _normalize_option(o) -> dict:
    """An option may arrive as a bare string ("A) 12"), or an object."""
    if isinstance(o, str):
        label, sep, rest = o.partition(")")
        if sep and len(label.strip()) <= 2:
            return {"label": label.strip(), "text": rest.strip()}
        return {"label": "", "text": o.strip()}
    if isinstance(o, dict):
        return {"label": str(o.get("label") or ""), "text": str(o.get("text") or "")}
    return {"label": "", "text": ""}


def _normalize_question(q) -> Optional[dict]:
    """A question may arrive as a bare string or as an object."""
    if isinstance(q, str):
        return {"text": q}
    if not isinstance(q, dict):
        return None
    opts = q.get("options") or q.get("choices") or []
    if not isinstance(opts, list):
        opts = []
    out = dict(q)
    out["options"] = [_normalize_option(o) for o in opts]
    return out


def _normalize_root(raw) -> dict:
    """Repair common LLM deviations before pydantic validation."""
    if isinstance(raw, list):
        raw = {"passages": [], "questions": raw}
    if not isinstance(raw, dict):
        return {"passages": [], "questions": []}

    raw_passages = raw.get("passages") or raw.get("passage") or []
    raw_questions = raw.get("questions") or raw.get("question") or []
    if not isinstance(raw_passages, list):
        raw_passages = [raw_passages]
    if not isinstance(raw_questions, list):
        raw_questions = [raw_questions]

    passages = [p for p in (_normalize_passage(x) for x in raw_passages) if p]
    questions = [q for q in (_normalize_question(x) for x in raw_questions) if q]
    return {"passages": passages, "questions": questions}


def _normalize_type(t: Optional[str]) -> str:
    if not t:
        return "UNKNOWN"
    up = t.strip().upper().replace("-", "_").replace(" ", "_")
    return up if up in QUESTION_TYPES else "UNKNOWN"


def _strip_span(haystack: str, needle: str, min_len: int = 40) -> str:
    """Remove `needle` from `haystack`, tolerant of whitespace differences.

    Used to undo duplication (e.g. a passage that the model also pasted into a
    question stem). Matching is case-insensitive and whitespace-flexible; we
    only strip needles long enough to be a real duplication, and never return an
    empty string (fall back to the original if stripping nukes everything).
    """
    if not haystack or not needle or len(needle.strip()) < min_len:
        return haystack
    words = [re.escape(w) for w in needle.split() if w]
    if not words:
        return haystack
    pattern = re.compile(r"\s+".join(words), re.IGNORECASE)
    cleaned = pattern.sub(" ", haystack)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned if cleaned else haystack


_ANSWER_LINE = re.compile(
    r"^\s*(correct\s+)?answer\s*[:\-).]?.*$", re.IGNORECASE | re.MULTILINE
)
_CHOICE_LABEL = re.compile(r"(?:^|\s)[\(\[]?([A-Da-d])[\)\.\:]\s")


def _truncate_choice_block(text: str) -> str:
    """Cut off a leaked 'A) … B) … C) … D) …' answer block.

    Leaked choices always sit at the END of a passage, after the real stimulus
    (and any leaked stem). We find the first 'A)' that is followed later by a
    'B)' and a 'C)' — a real choice run, not an incidental 'A)' — and drop
    everything from there on.
    """
    matches = list(_CHOICE_LABEL.finditer(text))
    if len(matches) < 3:
        return text
    for i, m in enumerate(matches):
        if m.group(1).upper() == "A":
            later = {x.group(1).upper() for x in matches[i + 1:]}
            if "B" in later and "C" in later:
                return text[: m.start()].strip()
    return text


def _clean_passage(
    text: str, question_stems: list[str], option_texts: list[str]
) -> str:
    """Strip question/answer leakage out of a passage.

    Targets the common failure where the model pastes the question stem AND the
    answer choices into the passage field (the passage should hold ONLY the
    shared stimulus). Removes, in order: 'Answer:' lines, a trailing labelled
    choice block, the linked questions' stems, and any individually-leaked
    option text.
    """
    if not text:
        return text
    out = _ANSWER_LINE.sub(" ", text)
    out = _truncate_choice_block(out)
    # remove each linked question's stem that leaked into the stimulus
    for stem in question_stems:
        out = _strip_span(out, stem, min_len=15)
    # belt-and-suspenders: remove any option text that survived
    for opt in option_texts:
        out = _strip_span(out, opt, min_len=12)
    out = re.sub(r"\s+", " ", out).strip()
    # if cleaning destroyed the passage, keep the original (better a noisy
    # passage than an empty one)
    return out if len(out) >= 20 else text


def _fuse_text(digital: str, ocr: str) -> str:
    digital = (digital or "").strip()
    ocr = (ocr or "").strip()
    if not digital:
        return ocr
    if not ocr:
        return digital
    # Digital text is authoritative; append OCR only if it adds material length.
    if len(ocr) > len(digital) * 1.3:
        return digital + "\n\n[OCR]\n" + ocr
    return digital


# ── Per-page work ──────────────────────────────────────────────────────────

@dataclass
class _PagePrep:
    page_no: int
    page_text: str
    llm_image: str
    figures: list           # list[pdf.Figure], indexed by page-LOCAL ref
    figure_list: str        # prompt text using page-local REF indices


@dataclass
class _PageResult:
    page_no: int
    prep: Optional[_PagePrep]
    parsed: Optional[dict]


def _sync_page_prep(data: bytes, pidx: int) -> _PagePrep:
    """Self-contained, thread-safe page prep.

    Opens its OWN PyMuPDF handle from the PDF bytes so it can run in a worker
    thread without sharing a (non-thread-safe) document object with other pages.
    Figures are referenced by page-local index; the merge step maps those to
    global asset refs.
    """
    doc = pdf.open_pdf(data)
    try:
        page = doc[pidx]
        page_no = pidx + 1

        scanned = pdf.is_scanned(page)
        blocks = pdf.get_text_blocks(page)
        digital_text = pdf.reading_order_text(page, blocks)
        page_png = pdf.render_page_png(page)

        ocr_text = ""
        if settings.ocr_mode == "force" or (
            settings.ocr_mode == "auto" and scanned
        ):
            ocr_text = ocr_page_png(page_png)

        page_text = _fuse_text(digital_text, ocr_text)

        figures = pdf.extract_figures(page)
        figure_lines = []
        for i, fig in enumerate(figures):
            b = [round(v) for v in fig.bbox]
            figure_lines.append(f"REF {i}: {fig.kind} at bbox {b}")
        figure_list = "\n".join(figure_lines)

        # Resize the page image to a vision-encoder-safe size for the LLM.
        llm_image = pdf.prepare_llm_image(page_png)

        return _PagePrep(
            page_no=page_no,
            page_text=page_text,
            llm_image=llm_image,
            figures=figures,
            figure_list=figure_list,
        )
    finally:
        doc.close()


async def _process_one_page(data: bytes, pidx: int, sem: asyncio.Semaphore, on_event) -> _PageResult:
    """Prep (in a thread) + vision-LLM structuring (async), with one retry."""
    page_no = pidx + 1
    async with sem:
        on_event("start", page_no)
        try:
            prep = await asyncio.to_thread(_sync_page_prep, data, pidx)
            parsed = await structure_page(
                prep.page_text, prep.llm_image, prep.figure_list, temperature=0.1
            )
            if parsed is None:
                parsed = await structure_page(
                    prep.page_text, prep.llm_image, prep.figure_list, temperature=0.0
                )
            return _PageResult(page_no=page_no, prep=prep, parsed=parsed)
        except Exception as e:
            log.exception("Page %d failed: %s", page_no, e)
            return _PageResult(page_no=page_no, prep=None, parsed=None)
        finally:
            on_event("done", page_no)


def _merge(results: dict[int, _PageResult], total_pages: int) -> dict:
    """Merge per-page results in page order into the final extraction payload."""
    passages: list[OutPassage] = []
    questions: list[OutQuestion] = []
    assets: list[OutAsset] = []
    passage_order = 0
    question_order = 0
    asset_ref = 0

    for page_no in sorted(results.keys()):
        res = results[page_no]
        if res.prep is None:
            continue

        # Assets: assign global refs to this page's figures (page order → stable).
        local_to_global_fig: dict[int, int] = {}
        for li, fig in enumerate(res.prep.figures):
            ref = asset_ref
            asset_ref += 1
            local_to_global_fig[li] = ref
            assets.append(
                OutAsset(
                    ref=ref,
                    kind=fig.kind,
                    page=page_no,
                    bbox=tuple(round(v, 1) for v in fig.bbox),
                    dataBase64=pdf.png_to_b64(fig.png),
                )
            )

        if res.parsed is None:
            log.warning("Page %d: LLM produced no valid JSON; skipping", page_no)
            continue

        try:
            page_result = LLMPageResult.model_validate(_normalize_root(res.parsed))
        except Exception as e:
            log.warning("Page %d: structure invalid after normalize: %s", page_no, e)
            continue

        # ── Deterministic cleanup (model-independent) ──
        # original (as-emitted) passage texts, used to detect duplication
        original_passages = {li: p.text for li, p in enumerate(page_result.passages)}
        # stems + options of questions referencing each passage → detect leakage
        stems_by_passage: dict[int, list[str]] = defaultdict(list)
        options_by_passage: dict[int, list[str]] = defaultdict(list)
        for q in page_result.questions:
            if q.passageRef is not None:
                if q.text:
                    stems_by_passage[q.passageRef].append(q.text)
                options_by_passage[q.passageRef].extend(
                    o.text for o in q.options if o.text
                )
        cleaned_passages = {
            li: _clean_passage(
                text,
                stems_by_passage.get(li, []),
                options_by_passage.get(li, []),
            )
            for li, text in original_passages.items()
        }

        # Passages (page-local index → global order).
        local_to_global_passage: dict[int, int] = {}
        for li in range(len(page_result.passages)):
            text = cleaned_passages.get(li, "")
            if not text.strip():
                continue
            local_to_global_passage[li] = passage_order
            passages.append(OutPassage(order=passage_order, text=text))
            passage_order += 1

        for q in page_result.questions:
            pref = (
                local_to_global_passage.get(q.passageRef)
                if q.passageRef is not None
                else None
            )
            # strip any passage text the model duplicated into the question stem
            q_text = q.text
            if q.passageRef is not None:
                q_text = _strip_span(q_text, original_passages.get(q.passageRef, ""))
            frefs = [
                local_to_global_fig[r]
                for r in q.figureRefs
                if r in local_to_global_fig
            ]
            questions.append(
                OutQuestion(
                    order=question_order,
                    type=_normalize_type(q.type),
                    text=q_text,
                    passageRef=pref,
                    options=[Option(label=o.label, text=o.text) for o in q.options],
                    answer=q.answer,
                    figureRefs=frefs,
                    explanation=q.explanation,
                    sourcePage=page_no,
                )
            )
            question_order += 1

    return {
        "type": "result",
        "pageCount": total_pages,
        "passages": [p.model_dump() for p in passages],
        "questions": [q.model_dump() for q in questions],
        "assets": [a.model_dump() for a in assets],
    }


async def extract_document_stream(
    data: bytes, page_start: Optional[int], page_end: Optional[int]
) -> AsyncIterator[dict]:
    """Stream progress events, then a final result event."""
    doc = pdf.open_pdf(data)
    total_pages = doc.page_count
    indices = pdf.page_indices(doc, page_start, page_end)
    doc.close()

    page_numbers = [i + 1 for i in indices]
    total = len(indices)

    # initial snapshot so the client can render the full page grid immediately
    yield {
        "type": "progress",
        "total": total,
        "pages": page_numbers,
        "done": [],
        "inflight": [],
    }

    if total == 0:
        yield {
            "type": "result",
            "pageCount": total_pages,
            "passages": [],
            "questions": [],
            "assets": [],
        }
        return

    sem = asyncio.Semaphore(max(1, settings.extract_concurrency))
    inflight: set[int] = set()
    done: set[int] = set()
    queue: asyncio.Queue = asyncio.Queue()

    def on_event(kind: str, page_no: int) -> None:
        if kind == "start":
            inflight.add(page_no)
        else:
            inflight.discard(page_no)
            done.add(page_no)
        queue.put_nowait(
            {
                "type": "progress",
                "total": total,
                "pages": page_numbers,
                "done": sorted(done),
                "inflight": sorted(inflight),
            }
        )

    results: dict[int, _PageResult] = {}

    async def runner() -> None:
        tasks = [
            asyncio.create_task(_process_one_page(data, pidx, sem, on_event))
            for pidx in indices
        ]
        for fut in asyncio.as_completed(tasks):
            res = await fut
            results[res.page_no] = res
        await queue.put(None)  # sentinel

    runner_task = asyncio.create_task(runner())

    try:
        while True:
            ev = await queue.get()
            if ev is None:
                break
            yield ev
        await runner_task
    finally:
        # If the client disconnects mid-stream, make sure the workers stop.
        if not runner_task.done():
            runner_task.cancel()

    yield _merge(results, total_pages)
