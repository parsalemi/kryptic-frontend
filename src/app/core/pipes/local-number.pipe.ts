import { Pipe, PipeTransform, inject } from '@angular/core';
import { LanguageService } from '../services/language.service';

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
