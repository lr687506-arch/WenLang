import type {
  PhoneticLanguage,
  PhoneticProvider,
  PhoneticToken,
} from './phoneticEngine';

type ExternalModule = Record<string, unknown>;

const CDN = {
  japanese: 'https://cdn.jsdelivr.net/npm/kuroshiro-analyzer-kuromoji@2.0.0-beta.3/+esm',
  wanakana: 'https://cdn.jsdelivr.net/npm/wanakana@5.3.1/+esm',
  mandarin: 'https://cdn.jsdelivr.net/npm/pinyin-pro@3.29.5/+esm',
  korean: 'https://cdn.jsdelivr.net/npm/hangul-romanization@1.0.1/+esm',
} as const;

async function loadExternalModule(url: string): Promise<ExternalModule> {
  // Dependencies are intentionally lazy: the reader does not download language
  // engines until the learner enables pronunciation for that language.
  return import(/* @vite-ignore */ url) as Promise<ExternalModule>;
}

function resolveDefault<T>(module: ExternalModule): T {
  return (module.default ?? module) as T;
}

function katakanaToHiragana(value: string): string {
  return Array.from(value, (character) => {
    const code = character.codePointAt(0) ?? 0;
    return code >= 0x30A1 && code <= 0x30F6
      ? String.fromCodePoint(code - 0x60)
      : character;
  }).join('');
}

interface KuromojiToken {
  surface_form?: string;
  reading?: string;
  pronunciation?: string;
  pos?: string;
  verbose?: { word_type?: string; word_position?: number };
}

interface KuromojiAnalyzerInstance {
  init(): Promise<void>;
  parse(text: string): Promise<KuromojiToken[]>;
}

interface KuromojiAnalyzerConstructor {
  new (options?: { dictPath?: string }): KuromojiAnalyzerInstance;
}

interface WanaKanaApi {
  toRomaji(value: string): string;
}

let japaneseAnalyzerPromise: Promise<{
  analyzer: KuromojiAnalyzerInstance;
  wanakana: WanaKanaApi;
}> | null = null;

async function getJapaneseAnalyzer() {
  if (!japaneseAnalyzerPromise) {
    japaneseAnalyzerPromise = (async () => {
      const [analyzerModule, wanakanaModule] = await Promise.all([
        loadExternalModule(CDN.japanese),
        loadExternalModule(CDN.wanakana),
      ]);
      const Analyzer = resolveDefault<KuromojiAnalyzerConstructor>(analyzerModule);
      const wanakana = resolveDefault<WanaKanaApi>(wanakanaModule);
      const analyzer = new Analyzer({
        // Matches the analyzer's pinned transitive kuromoji dependency.
        // jsDelivr provides CORS headers for browser dictionary requests.
        dictPath: 'https://cdn.jsdelivr.net/npm/kuromoji@0.1.2/dict/',
      });
      await analyzer.init();
      return { analyzer, wanakana };
    })().catch((error) => {
      japaneseAnalyzerPromise = null;
      throw error;
    });
  }
  return japaneseAnalyzerPromise;
}

export const japanesePhoneticProvider: PhoneticProvider = {
  language: 'ja',
  version: 'kuromoji-2.0.0-beta.3+wanakana-5.3.1.1',
  async annotate(source: string): Promise<PhoneticToken[]> {
    const { analyzer, wanakana } = await getJapaneseAnalyzer();
    const parsed = await analyzer.parse(source);
    const tokens: PhoneticToken[] = [];
    let cursor = 0;

    for (const token of parsed) {
      const original = token.surface_form;
      if (!original) continue;
      const start = source.indexOf(original, cursor);
      if (start < 0) continue;
      const end = start + original.length;
      const rawReading = token.reading || token.pronunciation || '';
      const reading = rawReading ? katakanaToHiragana(rawReading) : '';
      tokens.push({
        start,
        end,
        original,
        reading: reading || original,
        latin: reading ? wanakana.toRomaji(reading) : undefined,
        uncertain: !rawReading || token.verbose?.word_type === 'UNKNOWN',
      });
      cursor = end;
    }
    return tokens;
  },
};

interface PinyinApi {
  pinyin(
    text: string,
    options: { type: 'array'; toneType: 'symbol'; nonZh: 'consecutive' }
  ): string[];
}

let pinyinApiPromise: Promise<PinyinApi> | null = null;

async function getPinyinApi(): Promise<PinyinApi> {
  if (!pinyinApiPromise) {
    pinyinApiPromise = loadExternalModule(CDN.mandarin)
      .then((module) => {
        const api = (module.pinyin ? module : resolveDefault<ExternalModule>(module)) as ExternalModule;
        if (typeof api.pinyin !== 'function') throw new Error('A biblioteca pinyin-pro não expôs a função pinyin.');
        return api as unknown as PinyinApi;
      })
      .catch((error) => {
        pinyinApiPromise = null;
        throw error;
      });
  }
  return pinyinApiPromise;
}

const HAN_CHARACTER = /^\p{Script=Han}+$/u;

export const mandarinPhoneticProvider: PhoneticProvider = {
  language: 'zh',
  version: 'pinyin-pro-3.29.5',
  async annotate(source: string): Promise<PhoneticToken[]> {
    const { pinyin } = await getPinyinApi();
    const syllables = pinyin(source, {
      type: 'array',
      toneType: 'symbol',
      nonZh: 'consecutive',
    });
    const characters = Array.from(source);
    if (syllables.length !== characters.length) {
      throw new Error('A quantidade de sílabas retornada não corresponde aos caracteres do texto.');
    }

    const tokens: PhoneticToken[] = [];
    let offset = 0;
    characters.forEach((original, index) => {
      const start = offset;
      offset += original.length;
      const reading = syllables[index] || '';
      if (!HAN_CHARACTER.test(original) || !reading || reading === original) return;
      tokens.push({ start, end: offset, original, reading, uncertain: false });
    });
    return tokens;
  },
};

interface KoreanRomanizer {
  convert(text: string): string;
}

let koreanRomanizerPromise: Promise<KoreanRomanizer> | null = null;

async function getKoreanRomanizer(): Promise<KoreanRomanizer> {
  if (!koreanRomanizerPromise) {
    koreanRomanizerPromise = loadExternalModule(CDN.korean)
      .then((module) => {
        const api = resolveDefault<KoreanRomanizer>(module);
        if (typeof api.convert !== 'function') throw new Error('O romanizador coreano não expôs convert().');
        return api;
      })
      .catch((error) => {
        koreanRomanizerPromise = null;
        throw error;
      });
  }
  return koreanRomanizerPromise;
}

export const koreanPhoneticProvider: PhoneticProvider = {
  language: 'ko',
  version: 'hangul-romanization-1.0.1',
  async annotate(source: string): Promise<PhoneticToken[]> {
    const romanizer = await getKoreanRomanizer();
    const tokens: PhoneticToken[] = [];
    const words = /\S+/gu;
    let match: RegExpExecArray | null;
    while ((match = words.exec(source)) !== null) {
      const original = match[0];
      if (!/[\uAC00-\uD7A3]/u.test(original)) continue;
      const reading = romanizer.convert(original);
      if (!reading) continue;
      tokens.push({
        start: match.index,
        end: match.index + original.length,
        original,
        reading,
        latin: reading,
        uncertain: false,
      });
    }
    return tokens;
  },
};

export function getPhoneticProvider(language: PhoneticLanguage): PhoneticProvider {
  switch (language) {
    case 'ja': return japanesePhoneticProvider;
    case 'zh': return mandarinPhoneticProvider;
    case 'ko': return koreanPhoneticProvider;
  }
}
