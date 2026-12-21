import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { provideTransloco } from '@jsverse/transloco';
import en from '../../public/i18n/en.json';
import fa from '../../public/i18n/fa.json';
import { MemoryTranslocoLoader } from './core/i18n/memory-transloco.loader';
import { App } from './app';

/** Test loader that serves the real locale files synchronously. */
class AppSpecTranslocoLoader extends MemoryTranslocoLoader {
  constructor() {
    super({ en, fa });
  }
}

describe('App', () => {
  beforeEach(async () => {
    localStorage.clear();
    document.documentElement.lang = 'en';
    document.documentElement.dir = 'ltr';
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideTransloco({
          config: {
            availableLangs: ['en', 'fa'],
            defaultLang: 'en',
            fallbackLang: 'en',
            reRenderOnLangChange: true,
          },
          loader: AppSpecTranslocoLoader,
        }),
      ],
    }).compileComponents();
  });

  it('creates the app shell', () => {
    const fixture = TestBed.createComponent(App);
    expect(fixture.componentInstance).toBeTruthy();
  });

  it('shows the brand and guest links when signed out', async () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    await fixture.whenStable();

    const element = fixture.nativeElement as HTMLElement;
    // The wordmark is a masked SVG, so the brand's name comes from aria-label.
    expect(element.querySelector('.brand')?.getAttribute('aria-label')).toBe('Kryptic home');
    expect(element.textContent).toContain('Log in');
    expect(element.textContent).toContain('Sign up');
  });
});
