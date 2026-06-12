"""FastAPI extraction service (CLAUDE.md §8).

Endpoints:
  GET  /health  — liveness + provider info
  POST /meta    — page count + scanned-vs-digital heuristic
  POST /extract — streamed structured extraction (NDJSON: progress*, result)
"""
import json
import logging

from fastapi import FastAPI, File, Form, UploadFile, HTTPException
from fastapi.responses import StreamingResponse

from .config import settings
from . import pdf_utils as pdf
from .extract import extract_document_stream

logging.basicConfig(level=logging.INFO)
log = logging.getLogger("extractor")

app = FastAPI(title="QuizMorph Extractor", version="1.0.0")


@app.get("/health")
async def health():
    return {
        "status": "ok",
        "provider": settings.llm_provider,
        "model": settings.ollama_model
        if settings.llm_provider == "ollama"
        else settings.openai_model,
        "ocrMode": settings.ocr_mode,
    }


@app.post("/meta")
async def meta(file: UploadFile = File(...)):
    data = await file.read()
    try:
        doc = pdf.open_pdf(data)
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Invalid PDF: {e}")
    scanned_pages = sum(1 for i in range(doc.page_count) if pdf.is_scanned(doc[i]))
    return {
        "pageCount": doc.page_count,
        "scanned": scanned_pages > doc.page_count / 2,
        "scannedPages": scanned_pages,
    }


@app.post("/extract")
async def extract(
    file: UploadFile = File(...),
    pageStart: int | None = Form(default=None),
    pageEnd: int | None = Form(default=None),
):
    """Stream NDJSON: one line per event — many `progress`, then one `result`.

    A whole-job crash is surfaced as a final `{"type":"error"}` line rather than
    an HTTP error, since the response has already started streaming.
    """
    data = await file.read()
    if not data or data[:5] != b"%PDF-":
        raise HTTPException(status_code=400, detail="File is not a valid PDF")

    async def gen():
        try:
            async for event in extract_document_stream(data, pageStart, pageEnd):
                yield json.dumps(event) + "\n"
        except Exception as e:  # pragma: no cover - defensive
            log.exception("Extraction crashed")
            yield json.dumps({"type": "error", "detail": str(e)}) + "\n"

    return StreamingResponse(gen(), media_type="application/x-ndjson")
