# WenLang Audio Alignment Worker

Private FastAPI service that implements the contract expected by
`supabase/functions/align-text-audio`. It uses WhisperX forced alignment
against the publication's existing transcript; it does **not** run ASR to
replace the author's text.

## Requirements

- Python 3.12
- FFmpeg
- A host with enough RAM/CPU for PyTorch and the language alignment model.
- NVIDIA CUDA is optional. CPU mode is supported but slower.
- HTTPS endpoint reachable by the Supabase Edge Function.

WhisperX 3.8.6 is pinned. Its documented Python API loads a language-specific
alignment model and calls `whisperx.align(...)` with the supplied transcript.
See the [official WhisperX repository](https://github.com/m-bain/whisperX).

## Environment

Set these variables in the worker host (never in the browser):

- `ALIGNMENT_API_KEY`: long random secret. Must match Supabase secret
  `ALIGNMENT_SERVICE_API_KEY`.
- `ALLOWED_AUDIO_HOST`: exact Supabase project hostname, e.g.
  `ovunlzoqylndtxdijnyy.supabase.co`.
- `WHISPERX_DEVICE`: `auto` (default), `cpu`, or `cuda`.
- `MAX_AUDIO_BYTES`: default 52428800 (50 MiB).
- `MAX_AUDIO_SECONDS`: default 900 (15 minutes).

The worker accepts only HTTPS URLs on the exact configured Supabase host and
only objects under the public `wenlang-audios` Storage path. Redirects are
disabled to prevent URL redirection to an untrusted host. Requests require a
constant-time checked bearer token.

## Run locally

```bash
cd services/audio-alignment
python -m venv .venv
. .venv/bin/activate
pip install -r requirements.txt
export ALIGNMENT_API_KEY='replace-with-a-long-random-secret'
export ALLOWED_AUDIO_HOST='ovunlzoqylndtxdijnyy.supabase.co'
uvicorn app.main:app --host 0.0.0.0 --port 8000
```

Health check: `GET /health`.

## Connect to Supabase

After deploying the container to a trusted HTTPS host, configure these
Supabase Edge Function secrets:

- `ALIGNMENT_SERVICE_URL=https://<your-worker-host>`
- `ALIGNMENT_SERVICE_API_KEY=<same value as ALIGNMENT_API_KEY>`

Do not commit either secret. Keep JWT verification enabled on the Supabase
Edge Function. The Edge Function independently authenticates the WenLang
user and verifies publication ownership before forwarding the audio URL.

## API contract

`POST /v1/align` with a bearer token and JSON:

```json
{
  "audio_url": "https://<project>.supabase.co/storage/v1/object/public/wenlang-audios/...",
  "text": "Exact original publication text",
  "language": "FR",
  "word_timestamps": true,
  "return_character_offsets": true
}
```

Returns `{"words":[...]}`, where offsets are zero-based, end-exclusive UTF-16
indices to match JavaScript's `String.length` and `String.slice` used by the
WenLang Edge Function. Paragraph indices are zero-based.

## Deployment note

This repository contains the worker source and container definition only.
It is not deployed by a GitHub commit. Deploy it to a suitable CPU/GPU host,
then add the two Supabase secrets above. The first request for a language
downloads and caches its alignment model; provision sufficient memory and
allow outbound access to the model registry.
