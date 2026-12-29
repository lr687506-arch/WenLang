from app.main import _find_source_span, _to_utf16_index


def test_finds_repeated_words_in_order():
    source = "hello world, hello again"
    first = _find_source_span(source, "hello", 0)
    second = _find_source_span(source, "hello", first[1])
    assert first == (0, 5)
    assert second == (13, 18)


def test_matches_normalized_token():
    source = "Café déjà vu"
    assert _find_source_span(source, "cafe\u0301", 0) == (0, 4)


def test_utf16_offsets_match_javascript_string_indices():
    source = "A 😀 café"
    assert _to_utf16_index(2, source) == 3
    assert _to_utf16_index(len(source), source) == len(source.encode("utf-16-le")) // 2
