export interface LanguageOption {
  id: LanguageId;
  label: string;
  dir: 'ltr' | 'rtl';
  locale: string;
}

// Keep ids in sync with public/i18n/<id>.json and the pre-boot script in index.html.
export const LANGUAGE_IDS = ['en', 'fa'] as const;

export type LanguageId = (typeof LANGUAGE_IDS)[number];

export const DEFAULT_LANGUAGE: LanguageId = 'en';

export const LANGUAGES: readonly LanguageOption[] = [
  { id: 'en', label: 'English', dir: 'ltr', locale: 'en-US' },
  { id: 'fa', label: 'فارسی', dir: 'rtl', locale: 'fa-IR' },
];

export function isLanguageId(value: unknown): value is LanguageId {
  return typeof value === 'string' && (LANGUAGE_IDS as readonly string[]).includes(value);
}

export function languageOption(id: LanguageId): LanguageOption {
  return LANGUAGES.find((language) => language.id === id) ?? LANGUAGES[0];
}
