# QuizMorph-core

NestJS API + Python extraction service for QuizMorph (PDF → Google Forms).

```
QuizMorph-core/
  src/                # NestJS API (auth, documents, extraction jobs, Google Forms)
  prisma/             # Prisma schema
  extractor/          # Python FastAPI extraction service (PyMuPDF + OCR + vision LLM)
  prompts/            # versioned LLM prompts
  docker-compose.yml  # Postgres + Redis (+ optional extractor/ollama)
```

## Prerequisites

- Node.js 20+
- Python 3.11+
- Docker (for Postgres + Redis), or your own Postgres/Redis
- [Ollama](https://ollama.com) with a vision model: `ollama pull qwen2.5vl:7b`

## Setup

```bash
cp .env.example .env          # fill in JWT_SECRET + Google credentials
npm install
npm run db:up                 # start Postgres + Redis
npm run prisma:generate
npm run prisma:migrate        # creates the schema

# Python extractor (its own venv)
npm run extractor:setup       # creates extractor/.venv + installs requirements
# optional OCR for scanned PDFs (use Scripts\pip on Windows):
#   extractor/.venv/bin/pip install -r extractor/requirements-ocr.txt
```

## Run (three processes)

```bash
# 1) Ollama (vision LLM) — separate terminal
ollama serve

# 2) Python extractor
npm run extractor:dev         # http://localhost:8000  (GET /health)

# 3) NestJS API
npm run start:dev             # http://localhost:3001  (GET /health)
```

`GET /health` reports whether the extractor is reachable.

## Architecture

- **API (NestJS, Fastify)** — Google OAuth + JWT, PDF upload, BullMQ job
  orchestration, review/edit endpoints, Google Forms generation.
- **Extractor (FastAPI)** — receives a PDF, returns structured JSON
  (passages, questions, options, answers, figures as base64 PNG). The API
  Zod-validates the result and persists it.
- **Worker (BullMQ)** — runs extraction off the request path; lock duration is
  raised so long jobs aren't marked stalled.

See `../CLAUDE.md` for the full design and `../SETUP-CREDENTIALS.md` for the
credentials you must provide.

## Key endpoints

```
GET  /auth/google                 start OAuth
GET  /auth/google/callback        exchange code → JWT
GET  /auth/me                     current user

POST   /documents                 upload PDF (multipart "file")
GET    /documents                 list scans
GET    /documents/:id             exam detail
GET    /documents/:id/status      status + progress
POST   /documents/:id/process     enqueue extraction { fullDocument | pageStart,pageEnd }
PATCH  /documents/:id/questions/:qid   edit a question
DELETE /documents/:id/questions/:qid   delete a question
GET    /documents/:id/assets/:name     stream a figure (authz'd)
POST   /documents/:id/generate-form    create the Google Form { timerSeconds? }
GET    /documents/:id/forms            list generated forms
```
