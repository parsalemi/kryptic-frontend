import { describe, expect, it } from 'vitest';
import en from '../../../../public/i18n/en.json';
import fa from '../../../../public/i18n/fa.json';
import { ERROR_MESSAGE_KEYS } from './error-translator';
import { LANGUAGE_IDS } from './languages';

type Dict = Record<string, unknown>;

function flatten(value: unknown, prefix = ''): Record<string, string> {
  const out: Record<string, string> = {};
  if (typeof value === 'string') {
    out[prefix] = value;
    return out;
  }
  if (!value || typeof value !== 'object') {
    return out;
  }
  for (const [key, child] of Object.entries(value as Dict)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof child === 'string') {
      out[path] = child;
    } else {
      Object.assign(out, flatten(child, path));
    }
  }
  return out;
}

function placeholders(text: string): string[] {
  return [...text.matchAll(/\{\{\s*([\w.]+)\s*\}\}/g)].map((match) => match[1]).sort();
}

const enFlat = flatten(en);
const faFlat = flatten(fa);

describe('locale files', () => {
  it('ship a file for every supported language', () => {
    expect(LANGUAGE_IDS).toEqual(['en', 'fa']);
  });

  it('have identical key sets in English and Farsi', () => {
    const missingInFa = Object.keys(enFlat).filter((key) => !(key in faFlat));
    const missingInEn = Object.keys(faFlat).filter((key) => !(key in enFlat));
    expect(missingInFa).toEqual([]);
    expect(missingInEn).toEqual([]);
  });

  it('have no empty translations', () => {
    const empty = [...Object.entries(enFlat), ...Object.entries(faFlat)]
      .filter(([, value]) => !value.trim())
      .map(([key]) => key);
    expect(empty).toEqual([]);
  });

  it('use the same interpolation placeholders in both languages', () => {
    const mismatched = Object.keys(enFlat).filter(
      (key) =>
        JSON.stringify(placeholders(enFlat[key])) !== JSON.stringify(placeholders(faFlat[key] ?? '')),
    );
    expect(mismatched).toEqual([]);
  });

  it('contain every key referenced by the error translator', () => {
    const keys = [
      ...Object.values(ERROR_MESSAGE_KEYS),
      'errors.backend.mediaTooLarge',
      'errors.backend.missingFields',
      'errors.backend.invalidField',
      'errors.client.mediaTooLarge',
    ];
    for (const key of keys) {
      expect(enFlat, `en missing ${key}`).toHaveProperty(key);
      expect(faFlat, `fa missing ${key}`).toHaveProperty(key);
    }
  });

  it('never leaves Farsi ASCII digits outside technical identifiers', () => {
    // Algorithm names and PEM/PKCS labels (AES-256-GCM, RSA-4096-OAEP,
    // SHA-256, PKCS#8) are technical identifiers and keep ASCII digits.
    const withoutTechnicalTokens = (value: string) =>
      value.replace(/\b[A-Za-z][A-Za-z0-9#-]*\b/g, '');
    const offenders = Object.entries(faFlat).filter(
      ([, value]) =>
        /[0-9]/.test(withoutTechnicalTokens(value)) && !value.includes('{{'),
    );
    expect(offenders.map(([key]) => key)).toEqual([]);
  });
});
