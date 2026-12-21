import { inject } from '@angular/core';
import { CanActivateFn, Router, UrlTree } from '@angular/router';
import { isAdminRole } from '../models/user';
import { AuthService } from '../services/auth.service';

export const adminGuard: CanActivateFn = async (): Promise<boolean | UrlTree> => {
  const auth = inject(AuthService);
  const router = inject(Router);

  if (!auth.isAuthenticated()) {
    return router.createUrlTree(['/login']);
  }

  let user = auth.user();
  if (!user) {
    try {
      user = await auth.me();
    } catch {
      user = null;
    }
  }

  if (!user) {
    return router.createUrlTree(['/login']);
  }
  if (!isAdminRole(user.role)) {
    return router.createUrlTree(['/conversations']);
  }
  return true;
};
