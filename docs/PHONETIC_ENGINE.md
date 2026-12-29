# WenLang Phonetic Engine — architecture decision

Status: Phase 1 foundation (in progress)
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

1. Land provider-neutral contracts, source fingerprinting and local cache.
2. Add Japanese provider with lazy dictionary loading and unit fixtures for inflections, particles, mixed kana/kanji, punctuation and proper nouns.
3. Add Mandarin provider with polyphonic fixtures (including 着, 行, 重 and 乐).
4. Add Korean Revised Romanization fixtures for batchim and sound changes.
5. Integrate reader controls for continuous and segmented modes.
6. Add author correction workflow and only then evaluate a shared cache.

## Dependencies and release gate

No new runtime dependency is added in this foundation commit. Before adding packages, pin exact versions and update the lockfile using the repository's package manager. Japanese dependencies must be checked for browser compatibility, dictionary asset path, bundle size and license. The feature is not considered complete until build, typecheck and browser tests pass.
