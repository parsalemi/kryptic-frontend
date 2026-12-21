const ASCII_DIGITS = '0123456789';
const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

/** Convert ASCII digits to Persian digits when the active language is Farsi. */
export function localizeDigits(text: string, lang: string): string {
  if (lang !== 'fa') {
    return text;
  }
  return text.replace(/[0-9]/g, (digit) => PERSIAN_DIGITS[ASCII_DIGITS.indexOf(digit)]);
}

/**
 * Localize a formatted number-like string (digits, decimal and grouping
 * separators). Only apply this to numbers, never to keys, ids or ciphertext.
 */
export function localizeNumericText(text: string, lang: string): string {
  if (lang !== 'fa') {
    return text;
  }
  return localizeDigits(
    text
      .replace(/(\d)\.(\d)/g, '$1٫$2')
      .replace(/(\d),(\d)/g, '$1٬$2'),
    lang,
  );
}
