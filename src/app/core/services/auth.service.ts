import { Injectable, inject, signal, Signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ApiService } from './api.service';
import { EncryptionService } from './encryption.service';
import { SocketService } from './socket.service';
import { UserService } from './user.service';
import { AuthTokens, TokenStorage } from '../storage/token-storage';
import { loadKeyPair, saveKeyPair } from '../storage/indexed-db';
import {
  LoginDto,
  mapUserDto,
  RegisterDto,
  TwoFactorSetup,
  User,
  UserDtoData,
} from '../models/user';

interface LoginWireResponse {
  user?: UserDtoData;
  tokens?: AuthTokens;
  requires_2fa?: boolean;
  requires_2fa_setup?: boolean;
  challengeToken?: string;
  two_factor?: TwoFactorSetup;
  message?: string;
}

interface RegisterWireResponse {
  user?: UserDtoData;
  challengeToken?: string;
  two_factor?: TwoFactorSetup;
  message?: string;
}

interface TokensWireResponse {
  user?: UserDtoData;
  tokens?: AuthTokens;
  message?: string;
}

interface ErrorResponse {
  message?: string;
  error?: string;
}

export interface RegisterResult {
  user: User;
  challengeToken: string;
  twoFactor: TwoFactorSetup;
}

/** Result of the password step. Tokens only exist when 2FA is complete. */
export type LoginOutcome =
  | { kind: 'tokens'; user: User; tokens: AuthTokens }
  | { kind: '2fa'; challengeToken: string }
  | { kind: 'setup'; challengeToken: string; twoFactor: TwoFactorSetup; user: User };

function errorMessage(response: ErrorResponse | null | undefined, fallback: string): string {
  return response?.message || response?.error || fallback;
}

/** Pull the backend's message out of an HttpErrorResponse-like object. */
function httpErrorMessage(error: unknown, fallback: string): string {
  if (!error || typeof error !== 'object') {
    return fallback;
  }
  const body = (error as { error?: unknown }).error;
  if (body && typeof body === 'object') {
    const message = (body as { message?: unknown; error?: unknown }).message;
    if (typeof message === 'string' && message.trim()) {
      return message;
    }
    const nested = (body as { error?: unknown }).error;
    if (typeof nested === 'string' && nested.trim()) {
      return nested;
    }
  }
  if (typeof body === 'string' && body.trim()) {
    return body;
  }
  const message = (error as { message?: unknown }).message;
  return typeof message === 'string' && message.trim() ? message : fallback;
}

/**
 * Authentication session management.
 *
 * Every account uses two-factor authentication: registration returns the
 * authenticator enrolment material, and login never issues tokens until a valid
 * TOTP code has been submitted.
 *
 * Backend response shapes (from kryptic-backend AuthController):
 *   POST /auth/register    -> 201 { user, two_factor, challengeToken }
 *   POST /auth/login       -> 200 { requires_2fa, challengeToken }
 *                              or { requires_2fa_setup, challengeToken, two_factor, user }
 *                              or { user, tokens }
 *   POST /auth/2fa/verify  -> 200 { user, tokens }
 *   POST /auth/2fa/enable  -> 200 { user, tokens }
 *   POST /auth/refresh     -> 200 { accessToken }
 *   POST /auth/logout      -> 204 (no body)
 *   GET  /auth/me          -> 200 { user }
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly api = inject(ApiService);
  private readonly tokenStorage = inject(TokenStorage);
  private readonly socket = inject(SocketService);
  private readonly userService = inject(UserService);
  private readonly encryption = inject(EncryptionService);

  /** Reactive authentication state. True when an access token exists. */
  private readonly _isAuthenticated = signal<boolean>(!!this.tokenStorage.getAccessToken());
  readonly isAuthenticated = this._isAuthenticated.asReadonly();

  /** Reactive user profile. Populated during login, cleared during logout. */
  private readonly _user = signal<User | null>(null);
  readonly user: Signal<User | null> = this._user.asReadonly();

  /** POST an auth request, surfacing a readable backend message on failure. */
  private async post<T>(path: string, body: unknown, fallback: string): Promise<T> {
    try {
      return await firstValueFrom(this.api.post<T>(path, body));
    } catch (error: unknown) {
      throw new Error(httpErrorMessage(error, fallback));
    }
  }

  /**
   * Create the account and return the authenticator enrolment material. The
   * account only becomes usable after `enableTwoFactor` succeeds.
   */
  async register(dto: RegisterDto): Promise<RegisterResult> {
    const response = await this.post<RegisterWireResponse>(
      '/auth/register',
      dto,
      'Registration failed',
    );
    if (!response?.user || !response.challengeToken || !response.two_factor) {
      throw new Error(errorMessage(response, 'Registration failed'));
    }
    return {
      user: mapUserDto({ user: response.user }),
      challengeToken: response.challengeToken,
      twoFactor: response.two_factor,
    };
  }

  /** Verify the password and return the next step of the login flow. */
  async login(dto: LoginDto): Promise<LoginOutcome> {
    const response = await this.post<LoginWireResponse>(
      '/auth/login',
      dto,
      'Login failed',
    );

    if (response?.requires_2fa_setup) {
      if (!response.challengeToken || !response.two_factor || !response.user) {
        throw new Error(errorMessage(response, 'Login failed: invalid response'));
      }
      return {
        kind: 'setup',
        challengeToken: response.challengeToken,
        twoFactor: response.two_factor,
        user: mapUserDto({ user: response.user }),
      };
    }

    if (response?.requires_2fa) {
      if (!response.challengeToken) {
        throw new Error(errorMessage(response, 'Login failed: invalid response'));
      }
      return { kind: '2fa', challengeToken: response.challengeToken };
    }

    return { kind: 'tokens', ...this.completeLogin(response) };
  }

  /** Finish login with a code from an already-enrolled authenticator. */
  async verifyTwoFactor(
    challengeToken: string,
    code: string,
  ): Promise<{ user: User; tokens: AuthTokens }> {
    const response = await this.post<TokensWireResponse>(
      '/auth/2fa/verify',
      { challengeToken, code },
      'Invalid code. Please try again.',
    );
    return this.completeLogin(response);
  }

  /** Confirm the first code, enable 2FA and sign the user in. */
  async enableTwoFactor(
    challengeToken: string,
    code: string,
  ): Promise<{ user: User; tokens: AuthTokens }> {
    const response = await this.post<TokensWireResponse>(
      '/auth/2fa/enable',
      { challengeToken, code },
      'Could not verify the code. Please try again.',
    );
    return this.completeLogin(response);
  }

  /**
   * Store tokens, cache the profile, signal auth state and open the socket.
   */
  private completeLogin(response: TokensWireResponse | null | undefined): {
    user: User;
    tokens: AuthTokens;
  } {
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

  /**
   * Make sure this browser has a key pair and that the backend knows the
   * matching public key.
   *
   * Accounts created before keys were sent may have no public key, which would
   * make them unreachable ("recipient has no public key"). We reuse a key pair
   * already stored in IndexedDB, or generate one for a brand-new device/legacy
   * account, then publish the public half.
   */
  async ensureEncryptionKey(user: User): Promise<void> {
    try {
      if (user.publicKey) {
        // Migrates a legacy single-user IndexedDB record when it matches.
        await loadKeyPair(user.id, user.publicKey);
        return;
      }

      let keyPair = await loadKeyPair(user.id);
      if (!keyPair) {
        const generated = await this.encryption.generateKeyPair();
        await saveKeyPair(user.id, generated.publicKeyPem, generated.privateKeyPem);
        keyPair = {
          id: user.id,
          publicKeyPem: generated.publicKeyPem,
          privateKeyPem: generated.privateKeyPem,
        };
      }

      const updated = await this.userService.updateProfile({
        public_key: keyPair.publicKeyPem,
      });
      if (updated) {
        this.setUser(updated);
      }
    } catch {
      // Non-fatal: the user can still browse. Sending to them reports a clear
      // error until their public key is registered.
    }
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
