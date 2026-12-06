import { inject } from '@angular/core';
import { HttpInterceptorFn } from '@angular/common/http';
import { AuthService } from '../services/auth.service';

/**
 * Functional HTTP interceptor that attaches the Bearer access token to every
 * outgoing request, so protected backend endpoints are authorized.
 *
 * Angular functional interceptors receive `next` as a function
 * `(req) => Observable<HttpEvent>`, not a handler with a `.handle()` method.
 */
export const tokenInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(AuthService);
  const token = auth.accessToken;
  return token
    ? next(req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }))
    : next(req);
};
