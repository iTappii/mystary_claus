/// <reference path="../../../api/node_modules/vitest/globals.d.ts" />
import ru from '../locales/ru.json';
import kk from '../locales/kk.json';
import en from '../locales/en.json';

type JsonPrimitive = string | number | boolean | null;
type JsonValue = JsonPrimitive | JsonObject | JsonValue[];
interface JsonObject {
  [key: string]: JsonValue;
}

function flattenLocale(obj: JsonObject, prefix = ''): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
      Object.assign(result, flattenLocale(value as JsonObject, fullKey));
    } else {
      result[fullKey] = value;
    }
  }
  return result;
}

function extractPlaceholders(text: string): string[] {
  const matches = new Set<string>();
  const regex = /\{\{\s*([^}\s]+)\s*\}\}/g;
  let match: RegExpExecArray | null = regex.exec(text);
  while (match !== null) {
    matches.add(match[1]);
    match = regex.exec(text);
  }
  return Array.from(matches).sort();
}

const CRITICAL_ERROR_CODES = [
  'INVALID_CREDENTIALS',
  'EMAIL_EXISTS',
  'GROUP_NOT_FOUND',
  'GROUP_CLOSED',
  'GROUP_NOT_OPEN',
  'JOIN_DEADLINE_PASSED',
  'INVALID_DATES',
  'NOT_ENOUGH_MEMBERS',
  'IMPOSSIBLE_EXCLUSIONS',
  'NO_SOLUTION_WITHOUT_MUTUAL_PAIRS',
  'ONLY_MUTUAL_PAIRS_POSSIBLE',
  'DELIVERY_DISABLED',
  'ALREADY_RECEIVED',
  'INVALID_DELIVERY_TRANSITION',
  'FILE_TOO_LARGE',
  'INVALID_FILE_TYPE',
  'BOT_NOT_CONFIGURED',
  'AI_UNAVAILABLE',
  'RATE_LIMITED',
  'NOT_REVEALED',
  'UNAUTHORIZED',
  'FORBIDDEN',
  'VALIDATION_ERROR',
  'UNKNOWN',
] as const;

describe('i18n locale parity', () => {
  const ruFlat = flattenLocale(ru as JsonObject);
  const kkFlat = flattenLocale(kk as JsonObject);
  const enFlat = flattenLocale(en as JsonObject);

  const ruKeys = Object.keys(ruFlat).sort();
  const kkKeys = Object.keys(kkFlat).sort();
  const enKeys = Object.keys(enFlat).sort();

  it('has the exact same flattened key set across ru, kk, and en', () => {
    expect(kkKeys).toEqual(ruKeys);
    expect(enKeys).toEqual(ruKeys);
  });

  it('ensures every leaf value is a non-empty string across all locales', () => {
    for (const [localeName, flat] of [
      ['ru', ruFlat],
      ['kk', kkFlat],
      ['en', enFlat],
    ] as const) {
      for (const [key, value] of Object.entries(flat)) {
        expect(typeof value, `${localeName}.${key} must be a string`).toBe('string');
        expect((value as string).trim().length, `${localeName}.${key} must be non-empty`).toBeGreaterThan(0);
      }
    }
  });

  it('has the exact same {{placeholder}} variable set for every key across all locales', () => {
    for (const key of ruKeys) {
      const ruVars = extractPlaceholders(String(ruFlat[key]));
      const kkVars = extractPlaceholders(String(kkFlat[key]));
      const enVars = extractPlaceholders(String(enFlat[key]));

      expect(kkVars, `Placeholder mismatch in kk for key "${key}"`).toEqual(ruVars);
      expect(enVars, `Placeholder mismatch in en for key "${key}"`).toEqual(ruVars);
    }
  });

  it('contains zero Russian guillemets (« or ») in en.json', () => {
    const offendingKeys: string[] = [];
    for (const [key, value] of Object.entries(enFlat)) {
      const text = String(value);
      if (text.includes('«') || text.includes('»')) {
        offendingKeys.push(key);
      }
    }
    expect(offendingKeys).toEqual([]);
  });

  it('defines every critical backend error code under errors.* in all 3 locales', () => {
    for (const code of CRITICAL_ERROR_CODES) {
      const key = `errors.${code}`;
      expect(ruFlat[key], `Missing ${key} in ru.json`).toEqual(expect.any(String));
      expect(kkFlat[key], `Missing ${key} in kk.json`).toEqual(expect.any(String));
      expect(enFlat[key], `Missing ${key} in en.json`).toEqual(expect.any(String));
    }
  });
});
