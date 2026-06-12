"""Vision-LLM structuring (CLAUDE.md §9).

Default provider is Ollama (qwen2.5vl) — local, no API key. The provider is a
config switch so prod can point at a hosted multimodal API or self-hosted vLLM.
"""
import json
import logging
import os
import re
from typing import Optional

import httpx

from .config import settings

log = logging.getLogger("extractor.llm")

_HERE = os.path.dirname(__file__)


def _prompt_candidates() -> list[str]:
    name = settings.prompt_file
    return [
        os.environ.get("PROMPT_PATH", ""),
        os.path.join(_HERE, "..", "..", "prompts", name),  # native dev
        os.path.join(_HERE, "..", "prompts", name),  # extractor-local
        f"/srv/prompts/{name}",  # docker layout
    ]


def _resolve_prompt_path() -> str:
    for p in _prompt_candidates():
        if p and os.path.isfile(p):
            return p
    raise FileNotFoundError(
        f"{settings.prompt_file} prompt not found; set PROMPT_PATH env var"
    )


def load_prompt(page_text: str, figure_list: str) -> str:
    with open(_resolve_prompt_path(), "r", encoding="utf-8") as f:
        template = f.read()
    return template.replace("{figure_list}", figure_list or "(none)").replace(
        "{page_text}", page_text or "(no extractable text)"
    )


def _extract_json(raw: str) -> Optional[dict]:
    """Be forgiving: strip fences, then grab the outermost JSON object."""
    if not raw:
        return None
    s = raw.strip()
    s = re.sub(r"^```(?:json)?", "", s).strip()
    s = re.sub(r"```$", "", s).strip()
    try:
        return json.loads(s)
    except Exception:
        pass
    start, end = s.find("{"), s.rfind("}")
    if start != -1 and end != -1 and end > start:
        try:
            return json.loads(s[start : end + 1])
        except Exception:
            return None
    return None


async def _ollama(prompt: str, image_b64: str, temperature: float) -> Optional[dict]:
    payload = {
        "model": settings.ollama_model,
        "messages": [{"role": "user", "content": prompt, "images": [image_b64]}],
        "stream": False,
        "format": "json",
        "options": {
            "temperature": temperature,
            "num_ctx": settings.ollama_num_ctx,
        },
    }
    async with httpx.AsyncClient(timeout=settings.llm_timeout) as client:
        r = await client.post(f"{settings.ollama_base_url}/api/chat", json=payload)
        r.raise_for_status()
        data = r.json()
    return _extract_json(data.get("message", {}).get("content", ""))


async def _openai(prompt: str, image_b64: str, temperature: float) -> Optional[dict]:
    payload = {
        "model": settings.openai_model,
        "temperature": temperature,
        "response_format": {"type": "json_object"},
        "messages": [
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": prompt},
                    {
                        "type": "image_url",
                        "image_url": {"url": f"data:image/png;base64,{image_b64}"},
                    },
                ],
            }
        ],
    }
    headers = {"Authorization": f"Bearer {settings.openai_api_key}"}
    async with httpx.AsyncClient(timeout=settings.llm_timeout) as client:
        r = await client.post(
            f"{settings.openai_base_url}/chat/completions",
            json=payload,
            headers=headers,
        )
        r.raise_for_status()
        data = r.json()
    return _extract_json(data["choices"][0]["message"]["content"])


async def _anthropic(prompt: str, image_b64: str, temperature: float) -> Optional[dict]:
    payload = {
        "model": settings.anthropic_model,
        "max_tokens": 4096,
        "temperature": temperature,
        "messages": [
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": prompt},
                    {
                        "type": "image",
                        "source": {
                            "type": "base64",
                            "media_type": "image/png",
                            "data": image_b64,
                        },
                    },
                ],
            }
        ],
    }
    headers = {
        "x-api-key": settings.anthropic_api_key,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
    }
    async with httpx.AsyncClient(timeout=settings.llm_timeout) as client:
        r = await client.post(
            "https://api.anthropic.com/v1/messages", json=payload, headers=headers
        )
        r.raise_for_status()
        data = r.json()
    text = "".join(block.get("text", "") for block in data.get("content", []))
    return _extract_json(text)


async def structure_page(
    page_text: str, image_b64: str, figure_list: str, temperature: float = 0.1
) -> Optional[dict]:
    """Send one page to the configured vision LLM; return parsed JSON or None."""
    prompt = load_prompt(page_text, figure_list)
    provider = settings.llm_provider
    try:
        if provider == "ollama":
            return await _ollama(prompt, image_b64, temperature)
        if provider in ("openai", "vllm"):
            return await _openai(prompt, image_b64, temperature)
        if provider == "anthropic":
            return await _anthropic(prompt, image_b64, temperature)
        log.error("Unknown LLM_PROVIDER=%s", provider)
        return None
    except Exception as e:
        log.warning("LLM call failed (%s): %s", provider, e)
        return None
