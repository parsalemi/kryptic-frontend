/**
 * Supported UI languages.
 *
 * Keep the ids in sync with `LanguageService`, `public/i18n/<id>.json` and the
 * pre-boot language script in `index.html`. Adding a language means adding one
 * entry here plus its locale JSON file; routes never change.
 */
export interface LanguageOption {
  id: LanguageId;
  /** Native name shown in the language picker. */
  label: string;
  dir: 'ltr' | 'rtl';
  /** BCP-47 locale used for number formatting. */
  locale: string;
}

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
