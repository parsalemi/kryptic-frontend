import { Pipe, PipeTransform, inject } from '@angular/core';
import { LanguageService } from '../services/language.service';

/**
 * Formats numbers (and already-formatted numeric strings) using the active
 * language. Marked impure so an in-place language switch updates every value.
 *
 * Never apply this pipe to IDs, keys, fingerprints or other technical text.
 */
@Pipe({
  name: 'localNumber',
  standalone: true,
  pure: false,
})
export class LocalNumberPipe implements PipeTransform {
  private readonly language = inject(LanguageService);

  transform(
    value: number | string | null | undefined,
    options?: Intl.NumberFormatOptions,
  ): string {
    if (value === null || value === undefined) {
      return '';
    }
    if (typeof value === 'number') {
      return this.language.formatNumber(value, options);
    }
    return this.language.localizeNumericText(value);
  }
}
