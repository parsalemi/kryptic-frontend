import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { Translation, TranslocoService, provideTransloco } from '@jsverse/transloco';
import en from '../../../../public/i18n/en.json';
import fa from '../../../../public/i18n/fa.json';
import { LanguageService, LANGUAGE_STORAGE_KEY } from './language.service';

import { MemoryTranslocoLoader } from '../i18n/memory-transloco.loader';

class SpecLoader extends MemoryTranslocoLoader {
  constructor() {
    super({ en, fa });
  }
}

describe('LanguageService', () => {
  let service: LanguageService;
  let transloco: TranslocoService;

  beforeEach(() => {
    localStorage.clear();
    document.documentElement.lang = 'en';
    document.documentElement.dir = 'ltr';
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideTransloco({
          config: { availableLangs: ['en', 'fa'], defaultLang: 'en', fallbackLang: 'en' },
          loader: SpecLoader,
        }),
      ],
    });
    transloco = TestBed.inject(TranslocoService);
    transloco.setTranslation(en as unknown as Translation, 'en');
    transloco.setTranslation(fa as unknown as Translation, 'fa');
  });

  it('defaults to English/LTR and applies the document attributes', () => {
    service = TestBed.inject(LanguageService);
    expect(service.language()).toBe('en');
    expect(service.direction()).toBe('ltr');
    expect(document.documentElement.lang).toBe('en');
    expect(document.documentElement.dir).toBe('ltr');
  });

  it('applies a stored Farsi preference before initialization', () => {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, 'fa');
    service = TestBed.inject(LanguageService);
    expect(service.language()).toBe('fa');
    expect(service.direction()).toBe('rtl');
    expect(document.documentElement.lang).toBe('fa');
    expect(document.documentElement.dir).toBe('rtl');
  });

  it('loads, persists and applies Farsi when switched', async () => {
    service = TestBed.inject(LanguageService);
    await service.setLanguage('fa');

    expect(service.language()).toBe('fa');
    expect(service.translate('nav.brandLabel')).toBe('صفحه اصلی کریپتیک');
    expect(document.documentElement.lang).toBe('fa');
    expect(document.documentElement.dir).toBe('rtl');
    expect(localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe('fa');

    await service.setLanguage('en');
    expect(service.language()).toBe('en');
    expect(service.translate('nav.brandLabel')).toBe('Kryptic home');
    expect(document.documentElement.lang).toBe('en');
    expect(document.documentElement.dir).toBe('ltr');
    expect(localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe('en');
  });

  it('ignores unknown language ids', async () => {
    service = TestBed.inject(LanguageService);
    await service.setLanguage('xx' as never);
    expect(service.language()).toBe('en');
    expect(localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBeNull();
  });

  it('formats numbers with the active language', async () => {
    service = TestBed.inject(LanguageService);
    expect(service.formatNumber(1234)).toBe('1,234');

    await service.setLanguage('fa');
    const formatted = service.formatNumber(1234);
    expect(formatted).not.toMatch(/[0-9]/);
    expect(formatted).toContain('۱');
    expect(service.localizeNumericText('12.5 MB')).toBe('۱۲٫۵ MB');
    expect(service.localizeDigits('123')).toBe('۱۲۳');
  });

  it('translates error messages through errorMessage()', async () => {
    service = TestBed.inject(LanguageService);
    await service.setLanguage('fa');
    expect(
      service.errorMessage(new Error('Invalid credentials'), 'errors.client.loginFailed'),
    ).toBe('نام کاربری یا رمز عبور نادرست است.');
  });
});
