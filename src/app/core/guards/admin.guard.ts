import { inject } from '@angular/core';
import { CanActivateFn, Router, UrlTree } from '@angular/router';
import { isAdminRole } from '../models/user';
import { AuthService } from '../services/auth.service';

/**
 * Gate `/admin` behind the `admin` or `super_admin` role.
 *
 * After a page reload the cached profile is empty until `/auth/me` answers, so
 * the guard waits for it before deciding. Non-admins are sent back to the chat
 * instead of seeing the admin panel.
 */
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
