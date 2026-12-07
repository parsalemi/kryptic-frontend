import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ApiService } from './api.service';

/**
 * User-related API: own profile.
 *
 * Backend response shape (from kryptic-backend UserController):
 *   GET /users/me        -> 200 { user }
 *   GET /users/:userId   -> 200 { user }
 */
@Injectable({ providedIn: 'root' })
export class UserService {
  private readonly api = inject(ApiService);

  /** Own profile (GET /users/me). Backend returns { user } directly. */
  async me(): Promise<any> {
    const response = await firstValueFrom(this.api.get<any>('/users/me'));
    return response?.user;
  }
}
