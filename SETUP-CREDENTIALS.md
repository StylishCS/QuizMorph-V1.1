# Credentials & Setup Checklist

Everything you must provide to run QuizMorph end-to-end. Items are grouped by
**required** vs **optional**. Defaults are chosen so that, apart from Google,
you can run the whole stack locally with **no paid API keys**.

---

## 1. Google Cloud (REQUIRED) — OAuth + Forms + Drive

This is the only mandatory external account. It powers login **and** the Forms
generation (we act on the user's behalf in their own Drive).

### a. Create a project & enable APIs
1. Go to <https://console.cloud.google.com> → create/select a project.
2. **APIs & Services → Library** → enable:
   - **Google Forms API**
   - **Google Drive API**
   - **(People/OAuth is enabled implicitly for sign-in)**

### b. OAuth consent screen
1. **APIs & Services → OAuth consent screen** → User type **External**.
2. Fill app name, support email, developer email.
3. **Scopes** — add:
   - `openid`, `.../auth/userinfo.email`, `.../auth/userinfo.profile`
   - `https://www.googleapis.com/auth/forms.body`
   - `https://www.googleapis.com/auth/drive.file`
4. **Test users** — while the app is in "testing", add every Google account
   that will log in (your account, the client's account, etc.). Without this,
   sign-in is blocked.

### c. OAuth client credentials
1. **APIs & Services → Credentials → Create credentials → OAuth client ID**.
2. Application type: **Web application**.
3. **Authorized redirect URI** (must match exactly):
   - Dev: `http://localhost:3001/auth/google/callback`
   - Prod: `https://YOUR_API_DOMAIN/auth/google/callback`
4. Copy the **Client ID** and **Client secret**.

### → Put into `QuizMorph-core/.env`
```
GOOGLE_CLIENT_ID=<client id>
GOOGLE_CLIENT_SECRET=<client secret>
GOOGLE_CALLBACK_URL=http://localhost:3001/auth/google/callback
```

> Note: we request `access_type=offline` + `prompt=consent` so Google returns a
> **refresh token** on first login. That token is stored on the user row and is
> what lets us create Forms later. If a user revokes access, they just sign in
> again.

---

## 2. App secret (REQUIRED)

A random string used to sign the SPA's JWTs.

```bash
openssl rand -hex 32
```
### → `QuizMorph-core/.env`
```
JWT_SECRET=<paste the random hex>
```

---

## 3. Database & Redis (REQUIRED, but free/local by default)

`docker compose up -d postgres redis` provides both with the default
credentials already wired into `.env.example`:

```
DATABASE_URL=postgresql://quizmorph:quizmorph@localhost:5432/quizmorph?schema=public
REDIS_URL=redis://localhost:6379
```
If you use a managed Postgres/Redis instead, replace these URLs. No external
account is otherwise required.

---

## 4. Vision LLM (REQUIRED for extraction quality — local by default)

Extraction uses a **vision** model to read layout, charts, and figures.
**Default = Ollama, local, no API key.**

```bash
# install Ollama from https://ollama.com, then:
ollama pull qwen2.5vl:7b
ollama serve
```
### → `QuizMorph-core/extractor/.env`
```
LLM_PROVIDER=ollama
OLLAMA_BASE_URL=http://localhost:11434
OLLAMA_MODEL=qwen2.5vl:7b
```
Hardware: a ~7B vision model wants a GPU or a strong CPU + ~8GB free RAM. If the
machine can't run it, switch to a hosted provider in §6.

---

## 5. OCR for scanned PDFs (OPTIONAL)

Digital PDFs need no OCR. For **scanned** exams, install an OCR engine:

```bash
./QuizMorph-core/extractor/.venv/bin/pip install -r QuizMorph-core/extractor/requirements-ocr.txt
# PaddleOCR is preferred; pytesseract fallback also needs the system binary:
#   sudo apt-get install tesseract-ocr
```
No account/key needed. If neither engine is installed, scanned pages simply
fall back to the page-image sent to the vision model.

---

## 6. Hosted LLM (OPTIONAL — only if you don't want local Ollama)

The provider is a config switch. To use a hosted multimodal API instead:

**OpenAI (GPT-4o):**
```
LLM_PROVIDER=openai
OPENAI_API_KEY=sk-...
OPENAI_MODEL=gpt-4o
```
**Self-hosted vLLM (OpenAI-compatible):**
```
LLM_PROVIDER=vllm
OPENAI_BASE_URL=http://your-vllm-host/v1
OPENAI_MODEL=<served model name>
```
**Anthropic (Claude):**
```
LLM_PROVIDER=anthropic
ANTHROPIC_API_KEY=sk-ant-...
ANTHROPIC_MODEL=claude-sonnet-4-6
```
These are billed per token by the respective provider.

---

## 7. Quilgo timer (OPTIONAL — no key, manual step)

Quilgo has **no public API**, so we can't attach the timer automatically. When
you generate a form with a timer, the app stores the duration and shows
step-by-step instructions to attach Quilgo's add-on in Google Forms. Nothing to
configure.

---

## Summary table

| What | Required? | Where | Cost |
|---|---|---|---|
| Google OAuth client (ID + secret) | ✅ Yes | `QuizMorph-core/.env` | Free |
| Google Forms API + Drive API enabled | ✅ Yes | Google Cloud Console | Free |
| OAuth test users added | ✅ Yes (while in testing) | Consent screen | Free |
| `JWT_SECRET` | ✅ Yes | `QuizMorph-core/.env` | — |
| Postgres + Redis | ✅ Yes | docker-compose (default) | Free local |
| Ollama + `qwen2.5vl:7b` | ✅ Yes (default LLM) | local | Free |
| OCR engine (PaddleOCR/Tesseract) | ⬜ Optional (scanned PDFs) | extractor venv | Free |
| Hosted LLM key (OpenAI/Anthropic) | ⬜ Optional (instead of Ollama) | extractor `.env` | Paid |
| Quilgo | ⬜ Optional (manual) | n/a | Free add-on |

**Minimum to be fully functional:** a Google OAuth client (with Forms+Drive
enabled and yourself added as a test user), a `JWT_SECRET`, Docker for
Postgres/Redis, and Ollama running `qwen2.5vl:7b`.
