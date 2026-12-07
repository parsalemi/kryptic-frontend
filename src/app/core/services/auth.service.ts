import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ApiService } from './api.service';
import { TokenStorage } from '../storage/token-storage';
import { ENVIRONMENT } from '../config/env.token';
import { ApiResponse } from '../models/api-response';
import { RegisterDto, LoginDto } from '../models/user';

interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

interface AuthResponse {
  user: any;
  tokens: AuthTokens;
}

/**
 * Authentication session management.
 * Tokens are stored via TokenStorage (memory + localStorage).
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly api = inject(ApiService);
  private readonly tokenStorage = inject(TokenStorage);
  private readonly env = inject(ENVIRONMENT);

  async register(dto: RegisterDto): Promise<{ user: any; tokens: AuthTokens }> {
    const response = await firstValueFrom(this.api.post<AuthResponse>('/auth/register', dto));
    const data = extractAuthData(response);
    this.tokenStorage.set(data.tokens, data.tokens.expiresIn * 1000);
    return { user: data.user, tokens: data.tokens };
  }

  async login(dto: LoginDto): Promise<{ user: any; tokens: AuthTokens }> {
    const response = await firstValueFrom(this.api.post<AuthResponse>('/auth/login', dto));
    const data = extractAuthData(response);
    this.tokenStorage.set(data.tokens, data.tokens.expiresIn * 1000);
    return { user: data.user, tokens: data.tokens };
  }

  async logout(): Promise<void> {
    const refreshToken = this.tokenStorage.getRefreshToken();
    if (refreshToken) {
      try {
        await firstValueFrom(this.api.post('/auth/logout', { refreshToken }));
      } catch {
        /* ignore server errors during logout */
      }
    }
    this.tokenStorage.clear();
  }

  get accessToken(): string {
    return this.tokenStorage.getAccessToken();
  }

  isAuthenticated(): boolean {
    const token = this.tokenStorage.getAccessToken();
    return !!token && !this.tokenStorage.isExpired(this.env.tokenExpiryBufferMs);
  }
}

function extractAuthData(response: ApiResponse): any {
  if (!response.success) {
    throw new Error(response.error || response.message || 'Authentication failed');
  }
  return response.data;
}
