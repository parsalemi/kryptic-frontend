import { Observable } from 'rxjs';
import { TranslocoLoader } from '@jsverse/transloco';

/**
 * Synchronous loader for unit tests.
 *
 * Pass a map of translations keyed by language id to avoid HTTP requests in
 * tests while still going through Transloco's real translation pipeline.
 */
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
