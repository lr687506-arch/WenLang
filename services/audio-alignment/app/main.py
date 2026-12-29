from __future__ import annotations

import hmac
import os
import re
import tempfile
import threading
import unicodedata
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

import httpx
import numpy as np
import whisperx
from fastapi import FastAPI, Header, HTTPException
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

MAX_AUDIO_BYTES = int(os.getenv("MAX_AUDIO_BYTES", str(50 * 1024 * 1024)))
MAX_TEXT_CHARS = 20_000
MAX_AUDIO_SECONDS = int(os.getenv("MAX_AUDIO_SECONDS", "900"))
DEVICE_SETTING = os.getenv("WHISPERX_DEVICE", "auto").lower()
API_KEY = os.getenv("ALIGNMENT_API_KEY", "")
ALLOWED_AUDIO_HOST = os.getenv("ALLOWED_AUDIO_HOST", "").lower()
ALLOWED_AUDIO_PREFIX = "/storage/v1/object/public/wenlang-audios/"

app = FastAPI(title="WenLang Audio Alignment", version="1.0.0")
_model_cache: dict[str, tuple[Any, Any]] = {}
_model_lock = threading.Lock()


class AlignRequest(BaseModel):
    audio_url: str = Field(min_length=12, max_length=2048)
    text: str = Field(min_length=1, max_length=MAX_TEXT_CHARS)
    language: str = Field(min_length=2, max_length=12)
    word_timestamps: bool = True
    return_character_offsets: bool = True


def _language_code(value: str) -> str:
    code = value.strip().lower().replace("_", "-").split("-")[0]
    aliases = {"zh": "zh", "ja": "ja", "ko": "ko", "id": "id", "pt": "pt"}
    return aliases.get(code, code)


def _validate_audio_url(value: str) -> str:
    parsed = urlparse(value)
    if (
        parsed.scheme != "https"
        or not parsed.hostname
        or parsed.hostname.lower() != ALLOWED_AUDIO_HOST
        or parsed.port not in (None, 443)
        or parsed.username
        or parsed.password
        or not parsed.path.startswith(ALLOWED_AUDIO_PREFIX)
    ):
        raise HTTPException(status_code=400, detail="Audio URL is not an allowed WenLang Storage object.")
    return value


async def _download_audio(url: str, destination: Path) -> None:
    total = 0
    timeout = httpx.Timeout(connect=10.0, read=45.0, write=10.0, pool=10.0)
    async with httpx.AsyncClient(timeout=timeout, follow_redirects=False) as client:
        async with client.stream("GET", url) as response:
            if response.status_code != 200:
                raise HTTPException(status_code=502, detail="Could not retrieve the audio from Storage.")
            content_type = response.headers.get("content-type", "").lower()
            if not (content_type.startswith("audio/") or content_type in {"application/octet-stream", "video/mp4"}):
                raise HTTPException(status_code=415, detail="Storage object is not a supported audio file.")
            content_length = response.headers.get("content-length")
            if content_length and int(content_length) > MAX_AUDIO_BYTES:
                raise HTTPException(status_code=413, detail="Audio file exceeds the configured size limit.")
            with destination.open("wb") as output:
                async for chunk in response.aiter_bytes():
                    total += len(chunk)
                    if total > MAX_AUDIO_BYTES:
                        raise HTTPException(status_code=413, detail="Audio file exceeds the configured size limit.")
                    output.write(chunk)
    if total == 0:
        raise HTTPException(status_code=400, detail="Audio file is empty.")


def _get_alignment_model(language: str) -> tuple[Any, Any, str]:
    import torch

    device = DEVICE_SETTING
    if device == "auto":
        device = "cuda" if torch.cuda.is_available() else "cpu"
    with _model_lock:
        cached = _model_cache.get(language)
        if cached is None:
            model, metadata = whisperx.load_align_model(language_code=language, device=device)
            _model_cache[language] = (model, metadata)
            cached = (model, metadata)
    return cached[0], cached[1], device


def _normalized_with_offsets(text: str) -> tuple[str, list[int]]:
    normalized: list[str] = []
    offsets: list[int] = []
    for index, char in enumerate(text):
        for item in unicodedata.normalize("NFKC", char).casefold():
            if item.isspace():
                continue
            normalized.append(item)
            offsets.append(index)
    return "".join(normalized), offsets


def _find_source_span(source: str, token: str, cursor: int) -> tuple[int, int] | None:
    token = token.strip()
    if not token:
        return None

    exact = source.find(token, cursor)
    if exact >= 0:
        return exact, exact + len(token)

    normalized_source, source_offsets = _normalized_with_offsets(source)
    normalized_token, _ = _normalized_with_offsets(token)
    if not normalized_token:
        return None

    # Start at the first normalized source character at or after the cursor.
    normalized_cursor = next(
        (i for i, source_index in enumerate(source_offsets) if source_index >= cursor),
        len(source_offsets),
    )
    found = normalized_source.find(normalized_token, normalized_cursor)
    if found < 0:
        return None
    start = source_offsets[found]
    end = source_offsets[found + len(normalized_token) - 1] + 1
    return start, end


def _to_utf16_index(value: int, source: str) -> int:
    return len(source[:value].encode("utf-16-le")) // 2


def _align_file(audio_path: str, source_text: str, language: str) -> list[dict[str, Any]]:
    audio = whisperx.load_audio(audio_path)
    duration = float(len(audio)) / 16_000
    if duration <= 0 or duration > MAX_AUDIO_SECONDS:
        raise HTTPException(status_code=413, detail="Audio duration is outside the allowed range.")

    model, metadata, device = _get_alignment_model(language)
    segments = [{"start": 0.0, "end": duration, "text": source_text}]
    aligned = whisperx.align(
        segments,
        model,
        metadata,
        audio,
        device,
        return_char_alignments=False,
    )

    result: list[dict[str, Any]] = []
    cursor = 0
    previous_start = -1.0
    for segment in aligned.get("segments", []):
        for item in segment.get("words", []) or []:
            word = str(item.get("word", "")).strip()
            start = item.get("start")
            end = item.get("end")
            if not word or start is None or end is None:
                continue
            start = float(start)
            end = float(end)
            if not np.isfinite(start) or not np.isfinite(end) or start < 0 or end <= start:
                continue
            span = _find_source_span(source_text, word, cursor)
            if span is None:
                # Do not fabricate offsets: the Edge Function validates these
                # and will reject incomplete or mismatched alignment results.
                continue
            start_index, end_index = span
            if start < previous_start:
                continue
            result.append({
                "word": source_text[start_index:end_index],
                "start": start,
                "end": end,
                "start_index": _to_utf16_index(start_index, source_text),
                "end_index": _to_utf16_index(end_index, source_text),
                "paragraph_index": len(re.findall(r"\\n+", source_text[:start_index])),
            })
            cursor = end_index
            previous_start = start

    if not result:
        raise HTTPException(status_code=422, detail="WhisperX did not produce usable word alignments.")
    return result


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/v1/align")
async def align(request: AlignRequest, authorization: str | None = Header(default=None)) -> dict[str, Any]:
    if not API_KEY:
        raise HTTPException(status_code=503, detail="Alignment service API key is not configured.")
    expected = f"Bearer {API_KEY}"
    if not authorization or not hmac.compare_digest(authorization, expected):
        raise HTTPException(status_code=401, detail="Unauthorized.")

    if not request.text.strip():
        raise HTTPException(status_code=400, detail="Text cannot be blank.")
    if not ALLOWED_AUDIO_HOST:
        raise HTTPException(status_code=503, detail="Allowed Storage host is not configured.")

    audio_url = _validate_audio_url(request.audio_url)
    language = _language_code(request.language)

    suffix = Path(urlparse(audio_url).path).suffix.lower()
    if suffix not in {".mp3", ".wav", ".m4a", ".aac", ".ogg", ".flac", ".mp4", ".webm"}:
        suffix = ".audio"

    with tempfile.TemporaryDirectory(prefix="wenlang-align-") as temp_dir:
        audio_path = Path(temp_dir) / f"source{suffix}"
        await _download_audio(audio_url, audio_path)
        words = await run_in_threadpool(_align_file, str(audio_path), request.text, language)

    return {"words": words}
