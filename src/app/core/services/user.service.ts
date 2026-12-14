import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ApiService } from './api.service';
import { AvatarId } from '../models/avatar';
import {
  mapPublicUser,
  mapUserDto,
  PublicUser,
  User,
  UserDto,
  UserDtoData,
} from '../models/user';

interface PublicKeyDto {
  publicKey?: string;
  public_key?: string;
}

/**
 * User-related API: own profile, search, public keys.
 *
 * Backend response shapes (from kryptic-backend UserController):
 *   GET  /users/me                 -> 200 { user }
 *   GET  /users/:userId            -> 200 { user }
 *   GET  /users/:userId/public-key -> 200 { publicKey }
 *   GET  /users/search?username=   -> 200 { user }
 *   POST /users/status             -> 200 { status }
 *
 * Backend user fields are snake_case; mapping happens in `models/user`.
 */
@Injectable({ providedIn: 'root' })
export class UserService {
  private readonly api = inject(ApiService);

  /** Own profile (GET /users/me). */
  async me(): Promise<User | null> {
    const response = await firstValueFrom(this.api.get<UserDto>('/users/me'));
    return response?.user ? mapUserDto(response) : null;
  }

  /** Public profile of another user by id (GET /users/:userId). */
  async getById(userId: string): Promise<PublicUser | null> {
    const response = await firstValueFrom(
      this.api.get<{ user: UserDtoData }>(`/users/${userId}`),
    );
    return response?.user ? mapPublicUser(response.user) : null;
  }

  /** A user's RSA public key PEM (GET /users/:userId/public-key). */
  async getPublicKey(userId: string): Promise<string> {
    const response = await firstValueFrom(
      this.api.get<PublicKeyDto>(`/users/${userId}/public-key`),
    );
    const publicKey = response?.publicKey ?? response?.public_key ?? '';
    if (!publicKey) {
      throw new Error('Public key not available for this user');
    }
    return publicKey;
  }

  /** Find a user by exact username (GET /users/search?username=). */
  async search(username: string): Promise<PublicUser | null> {
    const response = await firstValueFrom(
      this.api.get<{ user: UserDtoData }>(
        `/users/search?username=${encodeURIComponent(username)}`,
      ),
    );
    return response?.user ? mapPublicUser(response.user) : null;
  }

  /** Update own profile (PUT /users/me). */
  async updateProfile(updates: {
    username?: string;
    password?: string;
    public_key?: string;
    avatar_id?: AvatarId | null;
  }): Promise<User | null> {
    const response = await firstValueFrom(
      this.api.put<UserDto>('/users/me', updates),
    );
    return response?.user ? mapUserDto(response) : null;
  }

  /** Update online status (POST /users/status). */
  async updateStatus(status: 'online' | 'offline' | 'busy' | 'away'): Promise<void> {
    await firstValueFrom(this.api.post('/users/status', { status }));
  }
}
