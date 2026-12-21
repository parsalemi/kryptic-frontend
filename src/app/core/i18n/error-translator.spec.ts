import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { Translation, TranslocoService, provideTransloco } from '@jsverse/transloco';
import en from '../../../../public/i18n/en.json';
import fa from '../../../../public/i18n/fa.json';
import {
  LocalizedError,
  displayError,
  isLocalizedError,
  localizeClientError,
  localizeHttpError,
  translateRawErrorMessage,
} from './error-translator';

import { MemoryTranslocoLoader } from './memory-transloco.loader';

class SpecLoader extends MemoryTranslocoLoader {
  constructor() {
    super({ en, fa });
  }
}

describe('error translator', () => {
  let i18n: TranslocoService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideTransloco({
          config: { availableLangs: ['en', 'fa'], defaultLang: 'en', fallbackLang: 'en' },
          loader: SpecLoader,
        }),
      ],
    });
    i18n = TestBed.inject(TranslocoService);
    i18n.setTranslation(en as unknown as Translation, 'en');
    i18n.setTranslation(fa as unknown as Translation, 'fa');
    i18n.setActiveLang('en');
  });

  it('translates known backend messages in English and Farsi', () => {
    const fallback = 'errors.client.loginFailed';
    expect(translateRawErrorMessage(i18n, 'Username already taken', fallback)).toBe(
      'That username is already taken.',
    );

    i18n.setActiveLang('fa');
    expect(translateRawErrorMessage(i18n, 'Username already taken', fallback)).toBe(
      'این نام کاربری قبلاً استفاده شده است.',
    );
  });

  it('maps client fallback messages too', () => {
    expect(translateRawErrorMessage(i18n, 'Login failed', 'errors.client.loginFailed')).toBe(
      'Login failed. Please try again.',
    );
    i18n.setActiveLang('fa');
    expect(translateRawErrorMessage(i18n, 'Login failed', 'errors.client.loginFailed')).toBe(
      'ورود انجام نشد. لطفاً دوباره تلاش کنید.',
    );
  });

  it('localizes numbers in dynamic media size errors', () => {
    expect(
      translateRawErrorMessage(
        i18n,
        'Attachments must be 10 MB or smaller.',
        'errors.client.mediaUploadFailed',
      ),
    ).toBe('Attachments must be 10 MB or smaller.');

    i18n.setActiveLang('fa');
    expect(
      translateRawErrorMessage(
        i18n,
        'Attachments must be 10 MB or smaller.',
        'errors.client.mediaUploadFailed',
      ),
    ).toBe('حجم پیوست‌ها باید ۱۰ MB یا کمتر باشد.');
  });

  it('handles dynamic backend validation messages', () => {
    expect(
      translateRawErrorMessage(i18n, 'Media files must be 5 MB or smaller.', 'errors.common'),
    ).toBe('Files must be 5 MB or smaller.');
    expect(
      translateRawErrorMessage(i18n, 'Missing required fields: email, password', 'errors.common'),
    ).toBe('Missing required fields: email, password');
    expect(translateRawErrorMessage(i18n, 'Invalid publicKey', 'errors.common')).toBe(
      'Invalid publicKey.',
    );

    i18n.setActiveLang('fa');
    expect(
      translateRawErrorMessage(i18n, 'Media files must be 5 MB or smaller.', 'errors.common'),
    ).toBe('حجم فایل‌ها باید ۵ مگابایت یا کمتر باشد.');
    expect(
      translateRawErrorMessage(i18n, 'Missing required fields: email, password', 'errors.common'),
    ).toBe('فیلدهای الزامی وارد نشده‌اند: email, password');
    expect(translateRawErrorMessage(i18n, 'Invalid publicKey', 'errors.common')).toBe(
      'مقدار publicKey نامعتبر است.',
    );
  });

  it('never leaks unknown English server messages into Farsi', () => {
    expect(
      translateRawErrorMessage(i18n, 'Some brand new backend error', 'errors.client.loginFailed'),
    ).toBe('Some brand new backend error');

    i18n.setActiveLang('fa');
    expect(
      translateRawErrorMessage(i18n, 'Some brand new backend error', 'errors.client.loginFailed'),
    ).toBe('ورود انجام نشد. لطفاً دوباره تلاش کنید.');
  });

  it('localizes HTTP error responses', () => {
    const error = { status: 400, error: { message: 'Password must be at least 8 characters' } };
    const localized = localizeHttpError(i18n, error, 'errors.client.loginFailed');
    expect(localized).toBeInstanceOf(LocalizedError);
    expect(isLocalizedError(localized)).toBe(true);
    expect(localized.message).toBe('Password must be at least 8 characters.');

    i18n.setActiveLang('fa');
    expect(localizeHttpError(i18n, error, 'errors.client.loginFailed').message).toBe(
      'رمز عبور باید دست‌کم ۸ نویسه باشد.',
    );
  });

  it('does not double-translate localized errors', () => {
    i18n.setActiveLang('fa');
    const localized = localizeClientError(i18n, 'errors.client.mediaUploadFailed');
    expect(displayError(i18n, localized, 'errors.client.loginFailed')).toBe(
      'بارگذاری پیوست انجام نشد.',
    );
    expect(localizeHttpError(i18n, localized, 'errors.client.loginFailed').message).toBe(
      'بارگذاری پیوست انجام نشد.',
    );
  });

  it('translates service errors and falls back for unknown values', () => {
    i18n.setActiveLang('fa');
    expect(
      displayError(i18n, new Error('Socket not connected'), 'errors.client.chatUnavailable'),
    ).toBe('چت متصل نیست.');
    expect(displayError(i18n, 'nope', 'errors.client.chatUnavailable')).toBe(
      'اتصال چت در دسترس نیست. لطفاً صفحه را بازخوانی کرده و دوباره تلاش کنید.',
    );
  });
});
