import { Injectable, inject, signal, Signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ApiService } from './api.service';
import { SocketService } from './socket.service';
import { AuthTokens, TokenStorage } from '../storage/token-storage';
import { LoginDto, mapUserDto, RegisterDto, User, UserDtoData } from '../models/user';

interface LoginResponse {
  user?: UserDtoData;
  tokens?: AuthTokens;
  message?: string;
}

interface RegisterResponse {
  user?: UserDtoData;
  message?: string;
}

interface ErrorResponse {
  message?: string;
  error?: string;
}

function errorMessage(response: ErrorResponse | null | undefined, fallback: string): string {
  return response?.message || response?.error || fallback;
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
  private readonly socket = inject(SocketService);

  /** Reactive authentication state. True when an access token exists. */
  private readonly _isAuthenticated = signal<boolean>(!!this.tokenStorage.getAccessToken());
  readonly isAuthenticated = this._isAuthenticated.asReadonly();

  /** Reactive user profile. Populated during login, cleared during logout. */
  private readonly _user = signal<User | null>(null);
  readonly user: Signal<User | null> = this._user.asReadonly();

  /**
   * Register a new account. Backend returns { user } only (no tokens),
   * so we redirect to /login after a successful registration.
   */
  async register(dto: RegisterDto): Promise<User> {
    const response = await firstValueFrom(
      this.api.post<RegisterResponse>('/auth/register', dto),
    );
    if (!response?.user) {
      throw new Error(errorMessage(response, 'Registration failed'));
    }
    return mapUserDto({ user: response.user });
  }

  /**
   * Log in. Backend returns { user, tokens }. Store tokens, cache the user
   * profile, and signal auth state.
   */
  async login(dto: LoginDto): Promise<{ user: User; tokens: AuthTokens }> {
    const response = await firstValueFrom(
      this.api.post<LoginResponse>('/auth/login', dto),
    );
    if (!response?.user || !response.tokens?.accessToken) {
      throw new Error(errorMessage(response, 'Login failed: invalid response'));
    }
    const user = mapUserDto({ user: response.user });
    this.tokenStorage.set(response.tokens, response.tokens.expiresIn * 1000);
    this._user.set(user);
    this._isAuthenticated.set(true);
    // Connect immediately so presence is accurate while the user is anywhere
    // in the app, and so real-time notifications arrive before opening chat.
    void this.socket.connect(response.tokens.accessToken);
    return { user, tokens: response.tokens };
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
    // Close the socket explicitly so the server marks the user offline
    // immediately; otherwise presence would stay "online" until the token
    // expires or the tab closes.
    this.socket.disconnect();
    this.tokenStorage.clear();
    this._user.set(null);
    this._isAuthenticated.set(false);
  }

  get accessToken(): string {
    return this.tokenStorage.getAccessToken();
  }

  /** Fetch own profile (GET /auth/me). Backend returns { user }. */
  async me(): Promise<User | null> {
    const response = await firstValueFrom(this.api.get<{ user: UserDtoData }>('/auth/me'));
    if (!response?.user) {
      return null;
    }
    const user = mapUserDto({ user: response.user });
    this._user.set(user);
    return user;
  }

  /** Cache a freshly fetched profile (used after profile updates). */
  setUser(user: User): void {
    this._user.set(user);
  }
}
