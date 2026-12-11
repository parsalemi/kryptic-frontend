import { inject } from '@angular/core';
import { HttpInterceptorFn, HttpErrorResponse } from '@angular/common/http';
import { catchError, throwError } from 'rxjs';
import { AuthService } from '../services/auth.service';
import { Router } from '@angular/router';

export const errorInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(AuthService);
  const router = inject(Router);

  // These endpoints return 401 for bad credentials or a bad/expired TOTP
  // challenge. Treating that as an expired session would log the user out and
  // throw away the in-progress login, so leave them to the calling page.
  const isPreSessionAuthRequest =
    /\/auth\/(login|register|recover\/verify|recover\/reset|2fa\/verify|2fa\/enable)$/.test(
      req.url,
    );

  return next(req).pipe(
    catchError((err: HttpErrorResponse) => {
      if (err.status === 401 && !isPreSessionAuthRequest) {
        auth.logout().catch(() => {
          /* best-effort */
        });
        router.navigateByUrl('/login');
      }
      return throwError(() => err);
    }),
  );
};
