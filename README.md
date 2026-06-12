# QuizMorph

Turn any PDF exam into a Google Form quiz — with figures, passages, and answer
keys. Built as **two separate projects**:

| Project | Stack | Role |
|---|---|---|
| **[QuizMorph-core](./QuizMorph-core)** | NestJS (Fastify) + Prisma/Postgres + BullMQ/Redis + a Python/FastAPI extractor | API: auth, uploads, extraction jobs, review/edit, Google Forms |
| **[QuizMorph-UI](./QuizMorph-UI)** | React + Vite + Tailwind | SPA: login, dashboard, upload, review/edit, generate form |

The Python PDF-extraction service lives **inside** `QuizMorph-core/extractor`
(PyMuPDF + optional OCR + a vision LLM); the API calls it over HTTP.

## Quick start

1. **Credentials** — read **[SETUP-CREDENTIALS.md](./SETUP-CREDENTIALS.md)**.
   Minimum: a Google OAuth client (Forms + Drive enabled), a `JWT_SECRET`,
   Docker for Postgres/Redis, and Ollama running `qwen2.5vl:7b`.
2. **Backend** — see [QuizMorph-core/README.md](./QuizMorph-core/README.md)
   (3 processes: Ollama, the extractor, the API).
3. **Frontend** — see [QuizMorph-UI/README.md](./QuizMorph-UI/README.md)
   (`npm run dev` → http://localhost:5173).

The original design blueprint is in [CLAUDE.md](./CLAUDE.md);
`SAT-Test-Form-A.pdf` is the reference exam (the figure extractor is verified
against it).
