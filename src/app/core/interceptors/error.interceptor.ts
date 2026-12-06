import { inject } from '@angular/core';
import { HttpInterceptorFn, HttpErrorResponse } from '@angular/common/http';
import { catchError, throwError } from 'rxjs';
import { AuthService } from '../services/auth.service';
import { Router } from '@angular/router';

/**
 * Functional HTTP interceptor that handles global error cases.
 * On 401 responses the session is considered invalid: the user is logged out
 * and redirected to the login page.
 */
export const errorInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(AuthService);
  const router = inject(Router);

  return next(req).pipe(
    catchError((err: HttpErrorResponse) => {
      if (err.status === 401) {
        auth.logout().catch(() => {
          /* logout best-effort */
        });
        router.navigateByUrl('/login');
      }
      return throwError(() => err);
    }),
  );
};
