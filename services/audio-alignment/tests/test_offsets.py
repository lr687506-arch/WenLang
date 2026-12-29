from app.offsets import find_source_span, to_utf16_index


def test_finds_repeated_words_in_order():
    source = "hello world, hello again"
    first = find_source_span(source, "hello", 0)
    second = find_source_span(source, "hello", first[1])
    assert first == (0, 5)
    assert second == (13, 18)


def test_matches_normalized_token():
    source = "Café déjà vu"
    assert find_source_span(source, "cafe\u0301", 0) == (0, 4)


def test_utf16_offsets_match_javascript_string_indices():
    source = "A 😀 café"
    assert to_utf16_index(3, source) == 4
    assert to_utf16_index(len(source), source) == len(source.encode("utf-16-le")) // 2


def test_cjk_tokens_are_mapped_without_whitespace():
    source = "今日は晴れです"
    assert find_source_span(source, "今日は", 0) == (0, 3)
    assert find_source_span(source, "晴れ", 3) == (3, 5)
