import { InjectionToken } from '@angular/core';
import { Environment, environment } from './app-config';

export type { Environment } from './app-config';

/**
 * Injection token for the environment configuration.
 * Injectable into any service/component and easy to mock in tests.
 */
export const ENVIRONMENT = new InjectionToken<Environment>('ENVIRONMENT', {
  providedIn: 'root',
  factory: () => environment,
});
