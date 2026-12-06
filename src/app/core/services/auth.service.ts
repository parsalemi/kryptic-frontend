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
  requiresTwoFactor?: boolean;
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

  /** Register a new account. publicKey is generated client-side and sent to the backend. */
  async register(dto: RegisterDto): Promise<{ user: any; tokens: AuthTokens }> {
    const response = await firstValueFrom(this.api.post<AuthResponse>('/auth/register', dto));
    const data = extractAuthData(response);
    this.tokenStorage.set(data.tokens, data.tokens.expiresIn * 1000);
    return { user: data.user, tokens: data.tokens };
  }

  /** Log in with email/password (+ optional 2FA code). */
  async login(dto: LoginDto): Promise<{
    user: any;
    tokens: AuthTokens;
    requiresTwoFactor?: boolean;
  }> {
    const response = await firstValueFrom(this.api.post<AuthResponse>('/auth/login', dto));
    const data = extractAuthData(response);
    this.tokenStorage.set(data.tokens, data.tokens.expiresIn * 1000);
    return {
      user: data.user,
      tokens: data.tokens,
      requiresTwoFactor: data.requiresTwoFactor,
    };
  }

  /** Log out: revoke the refresh token on the server, clear local state. */
  async logout(): Promise<void> {
    const refreshToken = this.tokenStorage.getRefreshToken();
    if (refreshToken) {
      try {
        await firstValueFrom(this.api.post('/auth/logout', { refreshToken }));
      } catch {
        // Ignore server errors during logout; local state is cleared regardless.
      }
    }
    this.tokenStorage.clear();
  }

  /** Refresh the access token using the refresh token. Returns the new access token. */
  async refresh(): Promise<string> {
    const refreshToken = this.tokenStorage.getRefreshToken();
    if (!refreshToken) {
      throw new Error('No refresh token available');
    }
    const response = await firstValueFrom(
      this.api.post<{ accessToken: string }>('/auth/refresh', refreshToken),
    );
    const data = extractAuthData(response);
    if (data.accessToken) {
      const ttlMs = Math.max(0, this.tokenStorage.getExpiresAt() - Date.now());
      this.tokenStorage.set(
        {
          accessToken: data.accessToken,
          refreshToken,
          expiresIn: Math.ceil(ttlMs / 1000),
        },
        this.tokenStorage.getExpiresAt(),
      );
    }
    return data.accessToken;
  }

  /** Get the authenticated user's profile. */
  async me(): Promise<any> {
    const response = await firstValueFrom(this.api.get<any>('/auth/me'));
    return extractAuthData(response);
  }

  get accessToken(): string {
    return this.tokenStorage.getAccessToken();
  }

  get refreshToken(): string {
    return this.tokenStorage.getRefreshToken();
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
