import React from 'react';
import type { PhoneticDisplayMode, PhoneticToken } from '../services/phoneticEngine';

interface PhoneticTextProps {
  text: string;
  tokens: PhoneticToken[];
  mode: PhoneticDisplayMode;
  className?: string;
}

/**
 * Renders pronunciation as a separate visual layer. The source text is emitted
 * verbatim and remains selectable/searchable; annotations never rewrite it.
 */
export function PhoneticText({ text, tokens, mode, className }: PhoneticTextProps) {
  const usable = tokens
    .filter((token) => token.start >= 0 && token.end <= text.length && token.end > token.start)
    .sort((a, b) => a.start - b.start);

  const parts: React.ReactNode[] = [];
  let cursor = 0;

  usable.forEach((token, index) => {
    // Ignore stale or overlapping offsets rather than rendering a corrupt line.
    if (token.start < cursor || text.slice(token.start, token.end) !== token.original) return;
    if (token.start > cursor) parts.push(text.slice(cursor, token.start));

    const annotation = mode === 'furigana' || mode === 'pinyin'
      ? (token.reading || token.latin)
      : mode === 'romaji' || mode === 'romanization'
        ? (token.latin || token.reading)
        : undefined;

    if (annotation && !token.uncertain) {
      parts.push(
        <ruby key={`phonetic-${index}-${token.start}`} className="wenlang-phonetic-ruby">
          {token.original}
          <rp>(</rp>
          <rt className="select-none" lang={mode === 'pinyin' ? 'zh-Latn-pinyin' : mode === 'furigana' ? 'ja' : mode === 'romaji' ? 'ja-Latn' : 'ko-Latn'}>
            {annotation}
          </rt>
          <rp>)</rp>
        </ruby>
      );
    } else {
      parts.push(token.original);
    }
    cursor = token.end;
  });

  if (cursor < text.length) parts.push(text.slice(cursor));
  return <span className={className}>{parts}</span>;
}
