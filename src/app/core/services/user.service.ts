import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ApiService } from './api.service';
import { mapUserDto, User, UserDto } from '../models/user';

/**
 * User-related API: own profile, search, public keys.
 *
 * Backend response shapes (from kryptic-backend UserController):
 *   GET /users/me        -> 200 { user }
 *   GET /users/:userId   -> 200 { user }
 *   GET /users/:userId/public-key -> 200 { public_key }
 *   GET /users/search?username=   -> 200 { user: { id, username, public_key, avatar_url, status } }
 *
 * Backend user fields are snake_case (public_key, avatar_url, etc.).
 */
@Injectable({ providedIn: 'root' })
export class UserService {
  private readonly api = inject(ApiService);

  /** Own profile (GET /users/me). Backend returns { user } directly. */
  async me(): Promise<User> {
    const response = await firstValueFrom(this.api.get<UserDto>('/users/me'));
    return mapUserDto(response) ?? null;
  }

  /** Profile of another user by id (GET /users/:userId). */
  async getById(userId: string): Promise<any> {
    const response = await firstValueFrom(this.api.get<any>(`/users/${userId}`));
    return response?.user ?? null;
  }

  /** A user's RSA public key PEM (GET /users/:userId/public-key). */
  async getPublicKey(userId: string): Promise<string> {
    const response = await firstValueFrom(
      this.api.get<any>(`/users/${userId}/public-key`),
    );
    const data = response?.public_key ?? response?.publicKey ?? null;
    if (!data) {
      throw new Error('Public key not available for this user');
    }
    return data;
  }

  /** Find a user by exact username (GET /users/search?username=). */
  async search(username: string): Promise<any> {
    const response = await firstValueFrom(
      this.api.get<any>(`/users/search?username=${encodeURIComponent(username)}`),
    );
    return response?.user ?? null;
  }

  /** Update online status (POST /users/status). */
  async updateStatus(status: 'online' | 'offline' | 'busy' | 'away'): Promise<void> {
    await firstValueFrom(this.api.post('/users/status', { status }));
  }
}
