import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ApiService } from './api.service';
import { TokenStorage } from '../storage/token-storage';

interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

/**
 * Authentication session management.
 * Tokens and user profile are stored via TokenStorage (memory + localStorage).
 * Authentication state and user profile are exposed as Signals so templates
 * reactively re-render when login/logout changes the state.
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

  /** Reactive authentication state. True when an access token exists. */
  private readonly _isAuthenticated = signal<boolean>(!!this.tokenStorage.getAccessToken());
  readonly isAuthenticated = this._isAuthenticated.asReadonly();

  /** Reactive user profile. Populated during login, cleared during logout. */
  private readonly _user = signal<any>(null);
  readonly user = this._user.asReadonly();

  /**
   * Register a new account. Backend returns { user } only (no tokens),
   * so we redirect to /login after a successful registration.
   */
  async register(dto: { username: string; email: string; password: string; public_key: string }): Promise<{ user: any }> {
    const response = await firstValueFrom(this.api.post<any>('/auth/register', dto));
    const user = response?.user;
    if (!user) {
      throw new Error(response?.error || response?.message || 'Registration failed');
    }
    return { user };
  }

  /**
   * Log in. Backend returns { user, tokens }. Store tokens, cache user profile,
   * and signal auth state.
   */
  async login(dto: { email: string; password: string }): Promise<{ user: any; tokens: AuthTokens }> {
    const response = await firstValueFrom(this.api.post<any>('/auth/login', dto));
    const user = response?.user;
    const tokens = response?.tokens;
    if (!user || !tokens?.accessToken) {
      throw new Error(response?.error || response?.message || 'Login failed: invalid response');
    }
    this.tokenStorage.set(tokens, tokens.expiresIn * 1000);
    this._user.set(user);
    this._isAuthenticated.set(true);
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
    this._user.set(null);
    this._isAuthenticated.set(false);
  }

  get accessToken(): string {
    return this.tokenStorage.getAccessToken();
  }

  /** Fetch own profile (GET /auth/me). Backend returns { user }. */
  async me(): Promise<any> {
    const response = await firstValueFrom(this.api.get<any>('/auth/me'));
    const user = response?.user;
    if (user) {
      this._user.set(user);
    }
    return user;
  }
}
