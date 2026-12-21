import { inject } from '@angular/core';
import { HttpInterceptorFn, HttpErrorResponse } from '@angular/common/http';
import { catchError, throwError } from 'rxjs';
import { AuthService } from '../services/auth.service';
import { Router } from '@angular/router';

export const errorInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(AuthService);
  const router = inject(Router);

  const isPreSessionAuthRequest =
    /\/auth\/(login|register|recover\/verify|recover\/reset|2fa\/verify|2fa\/enable)$/.test(
      req.url,
    );

  return next(req).pipe(
    catchError((err: HttpErrorResponse) => {
      if (err.status === 401 && !isPreSessionAuthRequest) {
        auth.logout().catch(() => {
        });
        router.navigateByUrl('/login');
      }
      return throwError(() => err);
    }),
  );
};
