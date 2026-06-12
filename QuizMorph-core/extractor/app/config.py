import os


class Settings:
    """Environment-driven config for the extractor."""

    llm_provider: str = os.getenv("LLM_PROVIDER", "ollama").lower()

    ollama_base_url: str = os.getenv("OLLAMA_BASE_URL", "http://localhost:11434")
    ollama_model: str = os.getenv("OLLAMA_MODEL", "qwen2.5vl:7b")

    openai_api_key: str = os.getenv("OPENAI_API_KEY", "")
    openai_base_url: str = os.getenv("OPENAI_BASE_URL", "https://api.openai.com/v1")
    openai_model: str = os.getenv("OPENAI_MODEL", "gpt-4o")

    anthropic_api_key: str = os.getenv("ANTHROPIC_API_KEY", "")
    anthropic_model: str = os.getenv("ANTHROPIC_MODEL", "claude-sonnet-4-6")

    ocr_mode: str = os.getenv("OCR_MODE", "auto").lower()  # auto | force | off
    render_dpi: int = int(os.getenv("RENDER_DPI", "150"))

    # Structuring prompt file (in prompts/). Bump the version to iterate on
    # extraction quality without touching code. PROMPT_PATH still overrides.
    prompt_file: str = os.getenv("PROMPT_FILE", "extract.v2.txt")

    # Context window requested from Ollama. MUST be large enough to hold the
    # page image tokens + page text + prompt + JSON output; if it overflows,
    # Ollama truncates and the qwen2.5-VL vision patch grid desyncs, raising a
    # GGML_ASSERT 500 that drops the WHOLE page (skipped questions). 4096 is too
    # small for text-dense pages (e.g. 3 "notes" questions); 8192 holds them.
    # Ollama serializes requests on one slot here, so only one num_ctx-sized KV
    # cache is live at a time — fits the ~12GB GPU. Raise/lower via env.
    ollama_num_ctx: int = int(os.getenv("OLLAMA_NUM_CTX", "8192"))

    # How many pages to structure concurrently. The vision-LLM call dominates
    # per-page time, so overlapping pages cuts wall-clock substantially. For real
    # parallel inference (not just queueing) Ollama needs OLLAMA_NUM_PARALLEL set
    # to a matching value. Keep modest so KV-cache memory stays within VRAM.
    extract_concurrency: int = int(os.getenv("EXTRACT_CONCURRENCY", "3"))

    # qwen2.5-VL (via Ollama) asserts on some image patch-grids. Snapping the
    # page image to multiples of 56 px and capping the long side avoids the
    # crash and speeds inference. See pdf_utils.prepare_llm_image.
    llm_image_max_side: int = int(os.getenv("LLM_IMAGE_MAX_SIDE", "1288"))
    llm_timeout: float = float(os.getenv("LLM_TIMEOUT", "300"))

    # Pages with less than this many extractable characters are treated as scanned.
    scanned_char_threshold: int = int(os.getenv("SCANNED_CHAR_THRESHOLD", "40"))


settings = Settings()
