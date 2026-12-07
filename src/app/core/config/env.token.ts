import { InjectionToken } from '@angular/core';
import { Environment, environment } from './app-config';

export type { Environment } from './app-config';

export const ENVIRONMENT = new InjectionToken<Environment>('ENVIRONMENT', {
  providedIn: 'root',
  factory: () => environment,
});
