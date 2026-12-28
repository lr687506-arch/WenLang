export interface ReadingSegment {
  id: string;
  position: number;
  paragraph_index: number;
  original_text: string;
  translated_text: string;
  start_index: number;
  end_index: number;
}

interface SentenceSpan {
  text: string;
  start: number;
  end: number;
  paragraphIndex: number;
}

function splitParagraphIntoSentences(paragraph: string, paragraphOffset: number, paragraphIndex: number): SentenceSpan[] {
  const spans: SentenceSpan[] = [];
  const sentencePattern = /[^.!?。！？]+[.!?。！？]+[”’"'\u00BB)\]]*|[^.!?。！？]+$/gu;
  let match: RegExpExecArray | null;
  while ((match = sentencePattern.exec(paragraph)) !== null) {
    const raw = match[0];
    const leading = raw.search(/\S/u);
    if (leading < 0) continue;
    const text = raw.trim();
    const start = paragraphOffset + match.index + leading;
    spans.push({ text, start, end: start + text.length, paragraphIndex });
  }
  if (spans.length === 0 && paragraph.trim()) {
    const leading = paragraph.search(/\S/u);
    const text = paragraph.trim();
    const start = paragraphOffset + leading;
    spans.push({ text, start, end: start + text.length, paragraphIndex });
  }
  return spans;
}

function splitText(content: string): SentenceSpan[] {
  const spans: SentenceSpan[] = [];
  let cursor = 0;
  content.split(/\n+/u).forEach((paragraph, paragraphIndex) => {
    const found = content.indexOf(paragraph, cursor);
    const offset = found >= 0 ? found : cursor;
    cursor = offset + paragraph.length;
    if (paragraph.trim()) spans.push(...splitParagraphIntoSentences(paragraph, offset, paragraphIndex));
  });
  return spans;
}

export function createAutoReadingSegments(content: string, translatedContent = ''): ReadingSegment[] {
  const originals = splitText(content);
  const translations = splitText(translatedContent);
  const translationsByParagraph = new Map<number, SentenceSpan[]>();
  const originalsByParagraph = new Map<number, SentenceSpan[]>();

  for (const span of originals) {
    const group = originalsByParagraph.get(span.paragraphIndex) || [];
    group.push(span);
    originalsByParagraph.set(span.paragraphIndex, group);
  }
  for (const span of translations) {
    const group = translationsByParagraph.get(span.paragraphIndex) || [];
    group.push(span);
    translationsByParagraph.set(span.paragraphIndex, group);
  }

  const paragraphPositions = new Map<number, number>();
  return originals.map((span, position) => {
    const sentenceIndex = paragraphPositions.get(span.paragraphIndex) || 0;
    paragraphPositions.set(span.paragraphIndex, sentenceIndex + 1);
    const originalGroup = originalsByParagraph.get(span.paragraphIndex) || [];
    const translationGroup = translationsByParagraph.get(span.paragraphIndex) || [];
    const translatedText = originalGroup.length === translationGroup.length
      ? translationGroup[sentenceIndex]?.text || ''
      : '';

    return {
      id: `segment-${position + 1}`,
      position,
      paragraph_index: span.paragraphIndex,
      original_text: span.text,
      translated_text: translatedText,
      start_index: span.start,
      end_index: span.end,
    };
  });
}

export function formatSegmentsForEditor(segments: ReadingSegment[]): string {
  const groups = new Map<number, ReadingSegment[]>();
  for (const segment of segments) {
    const group = groups.get(segment.paragraph_index) || [];
    group.push(segment);
    groups.set(segment.paragraph_index, group);
  }
  return [...groups.values()].map((group) => group.map((segment) => segment.original_text).join('\n')).join('\n\n');
}

export function parseManualReadingSegments(
  content: string,
  editorText: string,
  previousSegments: ReadingSegment[] = []
): ReadingSegment[] | null {
  const blocks = editorText.split(/\n\s*\n/u).map((block) => block.split(/\n/u).map((line) => line.trim()).filter(Boolean)).filter((block) => block.length);
  const lines = blocks.flat();
  const normalize = (value: string) => value.replace(/\s+/gu, ' ').trim();
  if (!lines.length || normalize(lines.join(' ')) !== normalize(content)) return null;

  const previousTranslations = new Map(previousSegments.map((segment) => [segment.original_text, segment.translated_text] as const));
  const result: ReadingSegment[] = [];
  let cursor = 0;
  let position = 0;
  for (let paragraphIndex = 0; paragraphIndex < blocks.length; paragraphIndex += 1) {
    for (const text of blocks[paragraphIndex]) {
      const start = content.indexOf(text, cursor);
      if (start < 0) return null;
      result.push({
        id: `segment-${position + 1}`,
        position,
        paragraph_index: paragraphIndex,
        original_text: text,
        translated_text: previousTranslations.get(text) || '',
        start_index: start,
        end_index: start + text.length,
      });
      cursor = start + text.length;
      position += 1;
    }
  }
  return result;
}
