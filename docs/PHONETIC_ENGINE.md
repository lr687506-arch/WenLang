# WenLang Phonetic Engine — architecture decision

Status: Phase 2 — provider adapters and mapping tests (in progress)
Branch: `feat/phonetic-engine`
Base: `feat/segmented-reading`

## Goals

- Add optional pronunciation annotations for Japanese, Mandarin Chinese and Korean.
- Preserve the exact source text and existing reading segments.
- Generate annotations lazily and cache them by source fingerprint, language and provider version.
- Keep the provider layer replaceable; language-specific behavior must not leak into the reader UI.
- Never silently display uncertain readings as authoritative.

## Data contract

`PhoneticDocument` stores source offsets and derived readings separately from the publication. Offsets refer to JavaScript UTF-16 string positions and are validated against the exact source before caching. The source fingerprint is SHA-256 over NFC-normalized text; the original text itself is not normalized or rewritten.

The first cache is local IndexedDB, with an in-memory fallback. This avoids a premature public database table and avoids exposing user-specific reading data. A later shared server cache should be introduced only after provider versions, licensing, cache ownership, invalidation and RLS are decided.

## Provider implementations

The first adapters are implemented in `src/services/phoneticProviders.ts` and loaded lazily only when a learner requests pronunciation. They currently load pinned ESM builds from jsDelivr, so the main application bundle does not absorb the language dictionaries or conversion engines. The source text is processed in the browser; text content is not sent to the CDN. The browser does request the language engine files and, for Japanese, the Kuromoji dictionary files.

Pinned external modules:

- `kuroshiro-analyzer-kuromoji@2.0.0-beta.3` (Kuromoji parser API) and `wanakana@5.3.1` (Hepburn-style kana-to-romaji conversion).
- `pinyin-pro@3.29.5` (contextual, tone-marked pinyin).
- `hangul-romanization@1.0.1` (Revised Romanization).

The Japanese analyzer is initialized once per page session and reset after a failed load so a retry is possible. Its dictionary URL is pinned to `kuromoji@0.1.2`, the analyzer beta's declared dependency. If CDN access or CORS is blocked, the provider rejects instead of silently returning invented readings. This CDN-backed stage is a prototype; production hardening should vendor/bundle the modules and dictionary with license notices after validating the deployment pipeline.

Pure mapping helpers are exported so offsets and language-specific mapping can be regression-tested without network access. Run `npm run test:phonetics`.

## Provider decisions

### Japanese

Use Kuroshiro with a Kuromoji morphological analyzer. It supports contextual tokenization and furigana/romaji conversion, unlike character-by-character kanji lookup. The dictionary payload is large, so initialization must be lazy and should not block the first paint. Provider output must preserve token offsets. Proper nouns, names and uncommon readings remain candidates for author correction.

### Mandarin

Use pinyin-pro for tone-marked pinyin and contextual polyphonic-character handling. The UI should display tone marks by default. Phrase context matters; isolated character conversion is not an acceptable fallback for ambiguous readings.

### Korean

Use Revised Romanization of Korean. Hangul remains the primary script; romanization is an optional aid and must not replace Hangul.

## UI principles

- Reader-level preference: hidden / shown.
- Japanese: furigana or Hepburn romaji (with a future option to show both).
- Mandarin: tone-marked pinyin.
- Korean: Revised Romanization.
- The same preference applies in continuous and segmented reading.
- Author corrections override generated readings for the exact source version.
- Accessible markup: use ruby/rt for furigana and keep pronunciation text available to assistive technology.

## Safety and correctness

- Do not change `texts.content`, `reading_segments.original_text` or translated content.
- Reject invalid or overlapping token offsets.
- Version cache keys by provider version and schema version.
- Do not store generated annotations in the publication content.
- Do not treat Korean romanization as a replacement for Hangul.
- Keep uncertain readings visibly distinguishable and correctable.

## Implementation sequence

1. Land provider-neutral contracts, source fingerprinting and local cache. (done)
2. Add lazy Japanese, Mandarin and Korean provider adapters. (implemented; real dictionary/CDN integration still needs browser validation)
3. Add deterministic mapping/offset regression tests. (implemented)
4. Add real-language fixtures for Japanese inflections, particles, mixed kana/kanji, proper nouns; Mandarin polyphonic cases including 着, 行, 重 and 乐; Korean batchim and sound changes.
5. Integrate reader controls for continuous and segmented modes.
6. Add author correction workflow and only then evaluate a shared cache.

## Dependencies and release gate

The adapters currently use exact-version CDN ESM imports to avoid adding unresolved package-lock entries through the GitHub contents API. Before production release, decide whether to bundle these dependencies locally; if so, pin exact versions and update `package-lock.json` with npm. The Japanese dictionary must be served with correct CORS and gzip behavior. The feature is not considered complete until build, typecheck, adapter smoke tests and real-browser dictionary/network tests pass.
