import { describe, expect, it } from 'vitest';
import { localizeDigits, localizeNumericText } from './digits';

describe('localizeDigits', () => {
  it('maps every ASCII digit to its Persian counterpart for Farsi', () => {
    expect(localizeDigits('0123456789', 'fa')).toBe('۰۱۲۳۴۵۶۷۸۹');
  });

  it('keeps non-digit characters untouched', () => {
    expect(localizeDigits('Kryptic 2FA: 123456 (v2)', 'fa')).toBe(
      'Kryptic ۲FA: ۱۲۳۴۵۶ (v۲)',
    );
  });

  it('leaves English text unchanged', () => {
    expect(localizeDigits('0123456789', 'en')).toBe('0123456789');
    expect(localizeDigits('Order 66', 'de')).toBe('Order 66');
  });
});

describe('localizeNumericText', () => {
  it('localizes digits and numeric separators for Farsi', () => {
    expect(localizeNumericText('1,234.5 MB', 'fa')).toBe('۱٬۲۳۴٫۵ MB');
    expect(localizeNumericText('4.5:1', 'fa')).toBe('۴٫۵:۱');
    expect(localizeNumericText('10:30', 'fa')).toBe('۱۰:۳۰');
  });

  it('does not change text for English or other languages', () => {
    expect(localizeNumericText('1,234.5 MB', 'en')).toBe('1,234.5 MB');
    expect(localizeNumericText('12:45', 'de')).toBe('12:45');
  });

  it('does not turn dots that are not between digits into decimals', () => {
    expect(localizeNumericText('v1.2 beta.', 'fa')).toBe('v۱٫۲ beta.');
  });
});
