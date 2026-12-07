import { Injectable, inject } from '@angular/core';
import { firstValueFrom, timeout } from 'rxjs';
import { ApiService } from './api.service';

/**
 * User-related API: own profile.
 *
 * Backend response shape (from kryptic-backend UserController):
 *   GET /users/me        -> 200 { user }
 *   GET /users/:userId   -> 200 { user }
 *
 * Backend user fields are snake_case (public_key, avatar_url, etc.).
 */
@Injectable({ providedIn: 'root' })
export class UserService {
  private readonly api = inject(ApiService);

  /** Own profile (GET /users/me). Backend returns { user } directly. */
  async me(): Promise<any> {
    console.log('[UserService.me] Calling GET /api/users/me');
    const response = await firstValueFrom(
      this.api.get<any>('/users/me').pipe(timeout(10000)),
    );
    console.log('[UserService.me] Raw response:', response);
    const user = response?.user ?? null;
    console.log('[UserService.me] Extracted user:', user);
    return user;
  }
}
