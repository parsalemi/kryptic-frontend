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

@Injectable({ providedIn: 'root' })
export class LanguageService {
  private readonly transloco = inject(TranslocoService);
  private readonly _language = signal<LanguageId>(readStoredLanguage());

  readonly language: Signal<LanguageId> = this._language.asReadonly();

  readonly option: Signal<LanguageOption> = computed(() => languageOption(this._language()));

  readonly direction: Signal<'ltr' | 'rtl'> = computed(() => this.option().dir);

  readonly locale: Signal<string> = computed(() => this.option().locale);

  readonly languages: readonly LanguageOption[] = LANGUAGES;
  readonly availableLangs: readonly LanguageId[] = LANGUAGE_IDS;

  constructor() {
    this.applyDocument(this._language());
    this.transloco.setActiveLang(this._language());
  }

  // Load the saved locale before the first route renders.
  async initialize(): Promise<void> {
    const lang = this._language();
    this.applyDocument(lang);
    try {
      await firstValueFrom(this.transloco.load(lang));
    } catch {
    }
    this.transloco.setActiveLang(lang);
  }

  async setLanguage(id: LanguageId): Promise<void> {
    if (!isLanguageId(id) || this._language() === id) {
      return;
    }
    this.applyDocument(id);
    try {
      localStorage.setItem(LANGUAGE_STORAGE_KEY, id);
    } catch {
    }
    try {
      await firstValueFrom(this.transloco.load(id));
    } catch {
    } finally {
      this._language.set(id);
      this.transloco.setActiveLang(id);
    }
  }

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

  localizeNumericText(text: string): string {
    return localizeNumericText(text, this._language());
  }

  localizeDigits(text: string): string {
    return localizeDigits(text, this._language());
  }

  translate(key: string, params?: Record<string, unknown>): string {
    this._language();
    return this.transloco.translate(key, params);
  }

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
