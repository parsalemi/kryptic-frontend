import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ApiService } from './api.service';
import { TokenStorage } from '../storage/token-storage';
import { ENVIRONMENT } from '../config/env.token';
import { RegisterDto, LoginDto } from '../models/user';

interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

/**
 * Authentication session management.
 * Tokens are stored via TokenStorage (memory + localStorage).
 *
 * Backend response shapes (from kryptic-backend AuthController):
 *   POST /auth/register -> 201 { user }            (NO tokens)
 *   POST /auth/login    -> 200 { user, tokens }
 *   POST /auth/refresh  -> 200 { accessToken }
 *   POST /auth/logout   -> 204 (no body)
 *   GET  /auth/me       -> 200 { user }
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly api = inject(ApiService);
  private readonly tokenStorage = inject(TokenStorage);
  private readonly env = inject(ENVIRONMENT);

  /**
   * Register a new account. Backend returns { user } only (no tokens),
   * so we redirect to /login after a successful registration.
   */
  async register(dto: RegisterDto): Promise<{ user: any }> {
    const response = await firstValueFrom(this.api.post<any>('/auth/register', dto));
    const user = response?.user;
    if (!user) {
      throw new Error(response?.error || response?.message || 'Registration failed');
    }
    return { user };
  }

  /**
   * Log in. Backend returns { user, tokens }. Store tokens and return them.
   */
  async login(dto: LoginDto): Promise<{ user: any; tokens: AuthTokens }> {
    const response = await firstValueFrom(this.api.post<any>('/auth/login', dto));
    const user = response?.user;
    const tokens = response?.tokens;
    if (!user || !tokens?.accessToken) {
      throw new Error(response?.error || response?.message || 'Login failed');
    }
    this.tokenStorage.set(tokens, tokens.expiresIn * 1000);
    return { user, tokens };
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
