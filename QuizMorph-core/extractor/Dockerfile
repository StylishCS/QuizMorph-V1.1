# Build from the QuizMorph-core root so we can copy both the extractor app and
# the shared prompts/ dir:  docker build -f extractor/Dockerfile .
FROM python:3.11-slim

# PyMuPDF wheels are self-contained; tesseract is the optional OCR fallback.
RUN apt-get update && apt-get install -y --no-install-recommends \
    tesseract-ocr \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /srv/app
COPY extractor/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY extractor/app ./app
COPY prompts /srv/prompts

EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
