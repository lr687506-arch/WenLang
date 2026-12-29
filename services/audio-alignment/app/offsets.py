from __future__ import annotations

import unicodedata


def _normalized_with_offsets(text: str) -> tuple[str, list[int], list[int]]:
    normalized: list[str] = []
    starts: list[int] = []
    ends: list[int] = []
    cluster = ""
    cluster_start = 0

    def flush() -> None:
        if not cluster:
            return
        for item in unicodedata.normalize("NFKC", cluster).casefold():
            if item.isspace():
                continue
            normalized.append(item)
            starts.append(cluster_start)
            ends.append(cluster_start + len(cluster))

    for index, char in enumerate(text):
        if unicodedata.combining(char) and cluster:
            cluster += char
        else:
            flush()
            cluster = char
            cluster_start = index
    flush()
    return "".join(normalized), starts, ends


def find_source_span(source: str, token: str, cursor: int = 0) -> tuple[int, int] | None:
    token = token.strip()
    if not token:
        return None

    exact = source.find(token, cursor)
    if exact >= 0:
        return exact, exact + len(token)

    normalized_source, source_starts, source_ends = _normalized_with_offsets(source)
    normalized_token, _, _ = _normalized_with_offsets(token)
    if not normalized_token:
        return None

    normalized_cursor = next(
        (index for index, source_index in enumerate(source_starts) if source_index >= cursor),
        len(source_starts),
    )
    found = normalized_source.find(normalized_token, normalized_cursor)
    if found < 0:
        return None
    return source_starts[found], source_ends[found + len(normalized_token) - 1]


def to_utf16_index(value: int, source: str) -> int:
    return len(source[:value].encode("utf-16-le")) // 2
