import { Routes } from '@angular/router';

/**
 * Application routes.
 *
 * Kept minimal on the infrastructure branch. Feature branches add their own
 * routes here as they are implemented:
 *   - feature/auth        -> /login, /register
 *   - feature/user-profile -> /users/*, /profile
 *   - feature/chat        -> /conversations, /conversations/:userId
 */
export const routes: Routes = [
  { path: '', redirectTo: '/login', pathMatch: 'full' },
  { path: '**', redirectTo: '/login' },
];
