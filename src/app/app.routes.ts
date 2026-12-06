import { Routes } from '@angular/router';
import { authGuard } from './core/guards/auth.guard';
import { guestGuard } from './core/guards/guest.guard';

/**
 * Application routes.
 *
 * Feature areas are lazy-loaded as they are implemented on their own branches:
 *   - feature/auth        -> /login, /register   (this branch)
 *   - feature/user-profile -> /users/*, /profile
 *   - feature/chat        -> /conversations, /conversations/:userId
 */
export const routes: Routes = [
  { path: '', redirectTo: '/login', pathMatch: 'full' },
  {
    path: 'login',
    canActivate: [guestGuard],
    loadComponent: () =>
      import('./features/auth/login/login.page').then((m) => m.LoginPage),
  },
  {
    path: 'register',
    canActivate: [guestGuard],
    loadComponent: () =>
      import('./features/auth/register/register.page').then(
        (m) => m.RegisterPage,
      ),
  },
  {
    path: 'users/search',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/users/user-search/user-search.page').then(
        (m) => m.UserSearchPage,
      ),
  },
  {
    path: 'users/:userId',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/users/user-profile/user-profile.page').then(
        (m) => m.UserProfilePage,
      ),
  },
  { path: '**', redirectTo: '/login' },
];
