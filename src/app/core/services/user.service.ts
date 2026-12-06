import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ApiService } from './api.service';
import { UserDto, mapUserDto } from '../models/user';
import { ApiResponse } from '../models/api-response';

/**
 * User-related API: profile, search, public keys.
 * Public keys are needed by the encryption service to encrypt session keys
 * before sending messages to another user.
 */
@Injectable({ providedIn: 'root' })
export class UserService {
  private readonly api = inject(ApiService);
  /** Cache of user public keys keyed by user id (PEM strings). */
  publicKeys = new Map<string, string>();

  /** Own profile (GET /users/me). */
  async me(): Promise<any> {
    const response = await firstValueFrom(this.api.get<any>('/users/me'));
    return extractData(response);
  }

  /** Profile of another user by id (GET /users/:userId). */
  async getById(userId: string): Promise<any> {
    const response = await firstValueFrom(this.api.get<any>(`/users/${userId}`));
    return extractData(response);
  }

  /** A user's RSA public key PEM (GET /users/:userId/public-key). */
  async getPublicKey(userId: string): Promise<string> {
    const cached = this.publicKeys.get(userId);
    if (cached) {
      return cached;
    }
    const response = await firstValueFrom(
      this.api.get<any>(`/users/${userId}/public-key`),
    );
    const data = extractData(response);
    const pem = data.public_key || data.publicKey;
    if (pem) {
      this.publicKeys.set(userId, pem);
    }
    return pem;
  }

  /** Find a user by exact username (GET /users/search?username=). */
  async search(username: string): Promise<any> {
    const response = await firstValueFrom(
      this.api.get<any>(`/users/search?username=${encodeURIComponent(username)}`),
    );
    return extractData(response);
  }

  /** Update online status (POST /users/status). */
  async updateStatus(status: 'online' | 'offline' | 'busy' | 'away'): Promise<void> {
    await firstValueFrom(this.api.post('/users/status', { status }));
  }
}

function extractData(response: ApiResponse): any {
  if (!response.success) {
    throw new Error(response.error || response.message || 'Request failed');
  }
  return response.data;
}
