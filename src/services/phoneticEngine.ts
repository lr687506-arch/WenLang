/**
 * WenLang Phonetic Engine — provider-neutral contracts and local cache.
 *
 * Pronunciation data is a derived layer. It must never replace or mutate
 * TextItem.content or ReadingSegment.original_text.
 */

export type PhoneticLanguage = 'ja' | 'zh' | 'ko';
export type PhoneticDisplayMode = 'furigana' | 'romaji' | 'pinyin' | 'romanization';

export interface PhoneticToken {
  /** Exact UTF-16 offsets into the original source string. */
  start: number;
  end: number;
  original: string;
  reading: string;
  /** Optional display form, e.g. Hepburn romaji or tone-marked pinyin. */
  latin?: string;
  /** True when the provider could not confidently resolve this token. */
  uncertain?: boolean;
}

export interface PhoneticDocument {
  schemaVersion: 1;
  engineVersion: string;
  language: PhoneticLanguage;
  sourceHash: string;
  tokens: PhoneticToken[];
  generatedAt: string;
}

export interface PhoneticProvider {
  readonly language: PhoneticLanguage;
  readonly version: string;
  annotate(source: string): Promise<PhoneticToken[]>;
}

const DB_NAME = 'wenlang-phonetics';
const DB_VERSION = 1;
const STORE_NAME = 'documents';
const memoryCache = new Map<string, PhoneticDocument>();

function cacheKey(language: PhoneticLanguage, sourceHash: string, engineVersion: string): string {
  return [language, engineVersion, sourceHash].join(':');
}

/** Stable content fingerprint; Web Crypto avoids weak ad-hoc hashes. */
export async function fingerprintSource(source: string): Promise<string> {
  if (!globalThis.crypto?.subtle) {
    throw new Error('A API de criptografia segura não está disponível neste navegador.');
  }
  const bytes = new TextEncoder().encode(source.normalize('NFC'));
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function openCache(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'key' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
    request.onblocked = () => resolve(null);
  });
}

export async function readPhoneticCache(
  language: PhoneticLanguage,
  sourceHash: string,
  engineVersion: string
): Promise<PhoneticDocument | null> {
  const key = cacheKey(language, sourceHash, engineVersion);
  const memory = memoryCache.get(key);
  if (memory) return memory;

  const db = await openCache();
  if (!db) return null;
  return new Promise((resolve) => {
    const request = db.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).get(key);
    request.onsuccess = () => {
      const record = request.result as { key: string; document: PhoneticDocument } | undefined;
      if (record?.document) {
        memoryCache.set(key, record.document);
        resolve(record.document);
      } else {
        resolve(null);
      }
      db.close();
    };
    request.onerror = () => {
      db.close();
      resolve(null);
    };
  });
}

export async function writePhoneticCache(document: PhoneticDocument): Promise<void> {
  const key = cacheKey(document.language, document.sourceHash, document.engineVersion);
  memoryCache.set(key, document);

  const db = await openCache();
  if (!db) return;
  await new Promise<void>((resolve) => {
    const transaction = db.transaction(STORE_NAME, 'readwrite');
    transaction.objectStore(STORE_NAME).put({ key, document });
    transaction.oncomplete = () => { db.close(); resolve(); };
    transaction.onerror = () => { db.close(); resolve(); };
    transaction.onabort = () => { db.close(); resolve(); };
  });
}

/**
 * Runs a registered provider and reuses a versioned local result when possible.
 * Provider registration is deliberately explicit: unsupported languages never
 * silently fall back to a misleading transliteration.
 */
export async function annotatePhonetics(
  source: string,
  provider: PhoneticProvider
): Promise<PhoneticDocument> {
  if (!source.trim()) {
    return {
      schemaVersion: 1,
      engineVersion: provider.version,
      language: provider.language,
      sourceHash: await fingerprintSource(source),
      tokens: [],
      generatedAt: new Date().toISOString(),
    };
  }

  const sourceHash = await fingerprintSource(source);
  const cached = await readPhoneticCache(provider.language, sourceHash, provider.version);
  if (cached) return cached;

  const tokens = await provider.annotate(source);
  let previousEnd = 0;
  for (const token of tokens) {
    if (
      !Number.isInteger(token.start) ||
      !Number.isInteger(token.end) ||
      token.start < previousEnd ||
      token.end <= token.start ||
      token.end > source.length ||
      source.slice(token.start, token.end) !== token.original
    ) {
      throw new Error('O mecanismo fonético retornou posições incompatíveis com o texto original.');
    }
    previousEnd = token.end;
  }

  const document: PhoneticDocument = {
    schemaVersion: 1,
    engineVersion: provider.version,
    language: provider.language,
    sourceHash,
    tokens,
    generatedAt: new Date().toISOString(),
  };
  await writePhoneticCache(document);
  return document;
}

export function normalizePhoneticLanguage(language: string): PhoneticLanguage | null {
  const normalized = language.trim().toLowerCase().replace('_', '-');
  if (['ja', 'ja-jp', 'japanese', 'japonês', 'japones'].includes(normalized)) return 'ja';
  if (['zh', 'zh-cn', 'zh-tw', 'zh-hans', 'zh-hant', 'chinese', 'mandarim', '中文'].includes(normalized)) return 'zh';
  if (['ko', 'ko-kr', 'korean', 'coreano', '한국어'].includes(normalized)) return 'ko';
  return null;
}

export function defaultPhoneticMode(language: PhoneticLanguage): PhoneticDisplayMode {
  if (language === 'ja') return 'furigana';
  if (language === 'zh') return 'pinyin';
  return 'romanization';
}
