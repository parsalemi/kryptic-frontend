import { Injectable, Signal, computed, inject, signal } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { firstValueFrom } from 'rxjs';
import {
  DEFAULT_LANGUAGE,
  LANGUAGE_IDS,
  LanguageId,
  LanguageOption,
  LANGUAGES,
  isLanguageId,
  languageOption,
} from '../i18n/languages';
import { localizeDigits, localizeNumericText } from '../i18n/digits';
import { displayError } from '../i18n/error-translator';

export const LANGUAGE_STORAGE_KEY = 'kryptic.language';

function readStoredLanguage(): LanguageId {
  if (typeof localStorage === 'undefined') {
    return DEFAULT_LANGUAGE;
  }
  try {
    const stored = localStorage.getItem(LANGUAGE_STORAGE_KEY);
    return isLanguageId(stored) ? stored : DEFAULT_LANGUAGE;
  } catch {
    return DEFAULT_LANGUAGE;
  }
}

/**
 * Owns the active UI language and document direction.
 *
 * Language is a per-browser preference stored synchronously so the inline
 * script in `index.html` can set `<html lang dir>` before Angular boots. Routes
 * are never localized. Transloco loads the matching JSON file from
 * `public/i18n/`.
 */
@Injectable({ providedIn: 'root' })
export class LanguageService {
  private readonly transloco = inject(TranslocoService);
  private readonly _language = signal<LanguageId>(readStoredLanguage());

  /** Active language id. */
  readonly language: Signal<LanguageId> = this._language.asReadonly();

  /** Active language metadata (direction, locale, native label). */
  readonly option: Signal<LanguageOption> = computed(() => languageOption(this._language()));

  /** Text direction for layout (`ltr` or `rtl`). */
  readonly direction: Signal<'ltr' | 'rtl'> = computed(() => this.option().dir);

  /** BCP-47 locale used for number formatting. */
  readonly locale: Signal<string> = computed(() => this.option().locale);

  /** All supported languages, in picker order. */
  readonly languages: readonly LanguageOption[] = LANGUAGES;
  readonly availableLangs: readonly LanguageId[] = LANGUAGE_IDS;

  constructor() {
    this.applyDocument(this._language());
    this.transloco.setActiveLang(this._language());
  }

  /** Load the active language before the first route renders. */
  async initialize(): Promise<void> {
    const lang = this._language();
    this.applyDocument(lang);
    try {
      await firstValueFrom(this.transloco.load(lang));
    } catch {
      /* Missing locale file falls back to the key / English defaults. */
    }
    this.transloco.setActiveLang(lang);
  }

  /** Switch language, persist it and update the document direction. */
  async setLanguage(id: LanguageId): Promise<void> {
    if (!isLanguageId(id) || this._language() === id) {
      return;
    }
    this.applyDocument(id);
    try {
      localStorage.setItem(LANGUAGE_STORAGE_KEY, id);
    } catch {
      /* storage disabled — the language still applies to this session */
    }
    try {
      await firstValueFrom(this.transloco.load(id));
    } catch {
      /* Fall through: setActiveLang falls back to the default language. */
    } finally {
      this._language.set(id);
      this.transloco.setActiveLang(id);
    }
  }

  /** Format a number with the active locale (Persian digits for Farsi). */
  formatNumber(
    value: number | null | undefined,
    options?: Intl.NumberFormatOptions,
  ): string {
    this._language();
    if (value === null || value === undefined || !Number.isFinite(Number(value))) {
      return '';
    }
    try {
      return new Intl.NumberFormat(this.locale(), options).format(Number(value));
    } catch {
      return String(value);
    }
  }

  /** Localize digits inside an already formatted numeric string. */
  localizeNumericText(text: string): string {
    return localizeNumericText(text, this._language());
  }

  /** Convert only ASCII digits to the active language's digits. */
  localizeDigits(text: string): string {
    return localizeDigits(text, this._language());
  }

  /** Translate a key for the current language (handy in services/TS). */
  translate(key: string, params?: Record<string, unknown>): string {
    // Read the signal so computed()/effect() consumers rerun on language change.
    this._language();
    return this.transloco.translate(key, params);
  }

  /**
   * Best-effort localized message for a caught error. Backend and service
   * messages are English and are mapped to a translation key by
   * `displayError`; already-localized errors pass through unchanged.
   */
  errorMessage(
    error: unknown,
    fallbackKey: string,
    params?: Record<string, unknown>,
  ): string {
    this._language();
    return displayError(this.transloco, error, fallbackKey, params);
  }

  private applyDocument(id: LanguageId): void {
    if (typeof document === 'undefined') {
      return;
    }
    const option = languageOption(id);
    const root = document.documentElement;
    root.lang = id;
    root.dir = option.dir;
  }
}
