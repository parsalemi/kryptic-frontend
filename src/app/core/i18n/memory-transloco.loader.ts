import { Observable } from 'rxjs';
import { TranslocoLoader } from '@jsverse/transloco';

export class MemoryTranslocoLoader implements TranslocoLoader {
  constructor(private readonly translations: Record<string, unknown> = {}) {}

  getTranslation(lang: string): Observable<Record<string, unknown>> {
    return new Observable((subscriber) => {
      subscriber.next(
        (this.translations[lang] as Record<string, unknown> | undefined) ?? {},
      );
      subscriber.complete();
    });
  }
}
