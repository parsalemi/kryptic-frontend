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

@Injectable({ providedIn: 'root' })
export class UserService {
  private readonly api = inject(ApiService);

  async me(): Promise<User | null> {
    const response = await firstValueFrom(this.api.get<UserDto>('/users/me'));
    return response?.user ? mapUserDto(response) : null;
  }

  async getById(userId: string): Promise<PublicUser | null> {
    const response = await firstValueFrom(
      this.api.get<{ user: UserDtoData }>(`/users/${userId}`),
    );
    return response?.user ? mapPublicUser(response.user) : null;
  }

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

  async search(username: string): Promise<PublicUser | null> {
    const response = await firstValueFrom(
      this.api.get<{ user: UserDtoData }>(
        `/users/search?username=${encodeURIComponent(username)}`,
      ),
    );
    return response?.user ? mapPublicUser(response.user) : null;
  }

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

  async updateStatus(status: 'online' | 'offline' | 'busy' | 'away'): Promise<void> {
    await firstValueFrom(this.api.post('/users/status', { status }));
  }
}
