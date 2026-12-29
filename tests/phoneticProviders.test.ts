import assert from 'node:assert/strict';
import {
  mapJapaneseTokens,
  mapKoreanWords,
  mapMandarinRuns,
} from '../src/services/phoneticProviders';

function assertValidOffsets(source: string, tokens: Array<{ start: number; end: number; original: string }>) {
  let previousEnd = 0;
  for (const token of tokens) {
    assert.ok(token.start >= previousEnd, 'tokens must be ordered and non-overlapping');
    assert.ok(token.end > token.start, 'token must have a positive length');
    assert.equal(source.slice(token.start, token.end), token.original, 'offsets must point to the exact source substring');
    previousEnd = token.end;
  }
}

function testJapaneseOffsetsAndReadings() {
  const source = '私は学校へ行きます。';
  const tokens = mapJapaneseTokens(source, [
    { surface_form: '私', reading: 'ワタシ' },
    { surface_form: 'は', reading: 'ハ' },
    { surface_form: '学校', reading: 'ガッコウ' },
    { surface_form: 'へ', reading: 'エ' },
    { surface_form: '行きます', reading: 'イキマス' },
    { surface_form: '。', reading: '。' },
  ], { toRomaji: (value) => `romaji:${value}` });

  assert.deepEqual(tokens.map((token) => token.reading), ['わたし', 'がっこう', 'え', 'いきます']);
  assert.equal(tokens[0].latin, 'romaji:わたし');
  assert.equal(tokens.length, 4, 'kana and punctuation that need no reading should not receive redundant ruby');
  assertValidOffsets(source, tokens);
}

function testMandarinPolyphonicContextAndOffsets() {
  const source = '我喜欢中文，今天';
  const calls: string[] = [];
  const tokens = mapMandarinRuns(source, (run) => {
    calls.push(run);
    const readings: Record<string, string> = {
      我: 'wǒ',
      喜: 'xǐ',
      欢: 'huān',
      中: 'zhōng',
      文: 'wén',
      今: 'jīn',
      天: 'tiān',
    };
    return Array.from(run, (character) => readings[character]);
  });

  assert.deepEqual(calls, ['我喜欢中文', '今天']);
  assert.deepEqual(tokens.map((token) => token.reading), ['wǒ', 'xǐ', 'huān', 'zhōng', 'wén', 'jīn', 'tiān']);
  assertValidOffsets(source, tokens);
}

function testKoreanWordOffsetsAndPunctuation() {
  const source = '안녕하세요, 저는 학생입니다!';
  const tokens = mapKoreanWords(source, (word) => `romanized-${word}`);

  assert.deepEqual(tokens.map((token) => token.original), ['안녕하세요,', '저는', '학생입니다!']);
  assert.equal(tokens[0].reading, 'romanized-안녕하세요,');
  assertValidOffsets(source, tokens);
}

function testUnicodeOffsetsUseUtf16() {
  const source = '😀我爱中文';
  const tokens = mapMandarinRuns(source, (run) => ['wǒ', 'ài', 'zhōng', 'wén']);
  assert.equal(tokens[0].start, 2, 'emoji occupies two UTF-16 code units');
  assertValidOffsets(source, tokens);
}

testJapaneseOffsetsAndReadings();
testMandarinPolyphonicContextAndOffsets();
testKoreanWordOffsetsAndPunctuation();
testUnicodeOffsetsUseUtf16();

process.stdout.write('Phonetic provider mapping tests passed.\n');
