import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { Translation, TranslocoService, provideTransloco } from '@jsverse/transloco';
import en from '../../../../public/i18n/en.json';
import fa from '../../../../public/i18n/fa.json';
import { MemoryTranslocoLoader } from '../i18n/memory-transloco.loader';
import { LanguageService } from '../services/language.service';
import { LocalNumberPipe } from './local-number.pipe';

class SpecLoader extends MemoryTranslocoLoader {
  constructor() {
    super({ en, fa });
  }
}

describe('LocalNumberPipe', () => {
  let pipe: LocalNumberPipe;
  let language: LanguageService;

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
    const transloco = TestBed.inject(TranslocoService);
    transloco.setTranslation(en as unknown as Translation, 'en');
    transloco.setTranslation(fa as unknown as Translation, 'fa');
    language = TestBed.inject(LanguageService);
    pipe = TestBed.runInInjectionContext(() => new LocalNumberPipe());
  });

  it('passes nullish values through as an empty string', () => {
    expect(pipe.transform(null)).toBe('');
    expect(pipe.transform(undefined)).toBe('');
  });

  it('formats numbers for English and Farsi', async () => {
    expect(pipe.transform(1234)).toBe('1,234');
    expect(pipe.transform(4.5, { minimumFractionDigits: 1 })).toBe('4.5');

    await language.setLanguage('fa');
    expect(pipe.transform(1234)).toMatch(/^[۰-۹٬,]+$/);
    expect(pipe.transform(1234)).not.toMatch(/[0-9]/);
  });

  it('localizes already-formatted numeric strings', async () => {
    expect(pipe.transform('12.5 MB')).toBe('12.5 MB');
    await language.setLanguage('fa');
    expect(pipe.transform('12.5 MB')).toBe('۱۲٫۵ MB');
  });
});
