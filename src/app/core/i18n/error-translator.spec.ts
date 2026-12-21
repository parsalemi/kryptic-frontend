import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { Translation, TranslocoService, provideTransloco } from '@jsverse/transloco';
import en from '../../../../public/i18n/en.json';
import fa from '../../../../public/i18n/fa.json';
import {
  ApiRequestError,
  LocalizedError,
  displayError,
  errorCode,
  errorStatus,
  isLocalizedError,
  localizeClientError,
  localizeHttpError,
  toApiRequestError,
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

  it('never displays unknown raw server messages in any language', () => {
    expect(
      translateRawErrorMessage(i18n, 'Some brand new backend error', 'errors.client.loginFailed'),
    ).toBe('Login failed. Please try again.');

    expect(
      translateRawErrorMessage(i18n, 'Some brand new backend error', 'errors.client.loginFailed'),
    ).not.toContain('brand new');

    i18n.setActiveLang('fa');
    expect(
      translateRawErrorMessage(i18n, 'Some brand new backend error', 'errors.client.loginFailed'),
    ).toBe('ورود انجام نشد. لطفاً دوباره تلاش کنید.');
  });

  it('never echoes unlocalized error keys or message-shaped validation text', () => {
    expect(
      translateRawErrorMessage(i18n, 'errors.unknown.serverDetail', 'errors.client.loginFailed'),
    ).toBe('Login failed. Please try again.');
    expect(
      translateRawErrorMessage(i18n, 'Invalid token internal-detail', 'errors.client.loginFailed'),
    ).toBe('Login failed. Please try again.');
    expect(
      translateRawErrorMessage(
        i18n,
        'Missing required fields: password=internal-detail',
        'errors.client.loginFailed',
      ),
    ).toBe('Login failed. Please try again.');
  });

  it('localizes sanitized backend error codes regardless of message text', () => {
    const error = {
      status: 409,
      error: { code: 'USERNAME_TAKEN', message: 'unexpected internal detail' },
    };
    const localized = localizeHttpError(i18n, error, 'errors.client.loginFailed');
    expect(localized.message).toBe('That username is already taken.');
    expect(displayError(i18n, error, 'errors.client.loginFailed')).toBe(
      'That username is already taken.',
    );

    i18n.setActiveLang('fa');
    expect(localizeHttpError(i18n, error, 'errors.client.loginFailed').message).toBe(
      'این نام کاربری قبلاً استفاده شده است.',
    );
  });

  it('keeps backend status and code when services wrap HTTP failures', () => {
    const httpError = {
      status: 404,
      error: { code: 'USER_NOT_FOUND', message: 'User not found' },
    };
    const wrapped = toApiRequestError(httpError, 'Could not load this profile.');
    expect(wrapped).toBeInstanceOf(ApiRequestError);
    expect(errorStatus(wrapped)).toBe(404);
    expect(errorCode(wrapped)).toBe('USER_NOT_FOUND');
    expect(displayError(i18n, wrapped, 'errors.client.profileLoadFailed')).toBe(
      'User not found.',
    );
  });

  it('localizes media size errors from backend codes and digits', () => {
    const error = {
      status: 413,
      error: { code: 'MEDIA_TOO_LARGE', message: 'Media files must be 5 MB or smaller' },
    };
    expect(displayError(i18n, error, 'errors.client.mediaUploadFailed')).toBe(
      'Files must be 5 MB or smaller.',
    );
    i18n.setActiveLang('fa');
    expect(displayError(i18n, error, 'errors.client.mediaUploadFailed')).toBe(
      'حجم فایل‌ها باید ۵ مگابایت یا کمتر باشد.',
    );
  });

  it('falls back to localized text for unknown structured backend errors', () => {
    const error = { status: 500, error: { code: 'SOME_NEW_CODE', message: 'stack trace' } };
    expect(displayError(i18n, error, 'errors.client.loginFailed')).toBe(
      'Login failed. Please try again.',
    );
    expect(displayError(i18n, error, 'errors.client.loginFailed')).not.toContain('stack');
    i18n.setActiveLang('fa');
    expect(displayError(i18n, error, 'errors.client.loginFailed')).toBe(
      'ورود انجام نشد. لطفاً دوباره تلاش کنید.',
    );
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
