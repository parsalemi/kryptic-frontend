import { computed, Injectable, inject, signal, Signal } from '@angular/core';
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
  RecoveryCodesResponse,
  RecoveryCodeStatus,
  RegisterDto,
  TwoFactorSetup,
  User,
  UserDtoData,
  isAdminRole,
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
  recovery_codes?: string[];
  message?: string;
}

interface RecoveryCodesWireResponse {
  recovery_codes?: string[];
  remaining?: number;
  message?: string;
}

interface ResetChallengeWireResponse {
  resetToken?: string;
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

export interface TwoFactorEnabledResult {
  user: User;
  tokens: AuthTokens;
  recoveryCodes: string[];
}

export type LoginOutcome =
  | { kind: 'tokens'; user: User; tokens: AuthTokens }
  | { kind: '2fa'; challengeToken: string }
  | { kind: 'setup'; challengeToken: string; twoFactor: TwoFactorSetup; user: User };

function errorMessage(response: ErrorResponse | null | undefined, fallback: string): string {
  return response?.message || response?.error || fallback;
}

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

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly api = inject(ApiService);
  private readonly tokenStorage = inject(TokenStorage);
  private readonly socket = inject(SocketService);
  private readonly userService = inject(UserService);
  private readonly encryption = inject(EncryptionService);

  private readonly _isAuthenticated = signal<boolean>(!!this.tokenStorage.getAccessToken());
  readonly isAuthenticated = this._isAuthenticated.asReadonly();

  private readonly _user = signal<User | null>(null);
  readonly user: Signal<User | null> = this._user.asReadonly();

  readonly isAdmin = computed(() => isAdminRole(this._user()?.role));

  readonly isSuperAdmin = computed(() => this._user()?.role === 'super_admin');

  private async post<T>(path: string, body: unknown, fallback: string): Promise<T> {
    try {
      return await firstValueFrom(this.api.post<T>(path, body));
    } catch (error: unknown) {
      throw new Error(httpErrorMessage(error, fallback));
    }
  }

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

  async enableTwoFactor(
    challengeToken: string,
    code: string,
  ): Promise<TwoFactorEnabledResult> {
    const response = await this.post<TokensWireResponse>(
      '/auth/2fa/enable',
      { challengeToken, code },
      'Could not verify the code. Please try again.',
    );
    const session = this.completeLogin(response);
    const recoveryCodes = response?.recovery_codes ?? [];
    if (recoveryCodes.length === 0) {
      throw new Error('Recovery codes were not returned. Please contact support.');
    }
    return { ...session, recoveryCodes };
  }

  async getRecoveryCodeStatus(): Promise<RecoveryCodeStatus> {
    try {
      const response = await firstValueFrom(
        this.api.get<RecoveryCodesWireResponse>('/auth/recovery-codes'),
      );
      return { remaining: response?.remaining ?? 0 };
    } catch (error: unknown) {
      throw new Error(httpErrorMessage(error, 'Could not load recovery codes'));
    }
  }

  async regenerateRecoveryCodes(password: string): Promise<RecoveryCodesResponse> {
    const response = await this.post<RecoveryCodesWireResponse>(
      '/auth/recovery-codes',
      { password },
      'Could not generate recovery codes',
    );
    if (!Array.isArray(response?.recovery_codes) || response.recovery_codes.length === 0) {
      throw new Error(errorMessage(response, 'Could not generate recovery codes'));
    }
    return { recovery_codes: response.recovery_codes };
  }

  async verifyRecoveryCode(username: string, recoveryCode: string): Promise<string> {
    const response = await this.post<ResetChallengeWireResponse>(
      '/auth/recover/verify',
      { username: username.trim(), recoveryCode: recoveryCode.trim() },
      'Invalid username or recovery code',
    );
    if (!response?.resetToken) {
      throw new Error(errorMessage(response, 'Invalid username or recovery code'));
    }
    return response.resetToken;
  }

  async resetPassword(resetToken: string, newPassword: string): Promise<void> {
    try {
      await firstValueFrom(
        this.api.post('/auth/recover/reset', { resetToken, newPassword }),
      );
    } catch (error: unknown) {
      throw new Error(httpErrorMessage(error, 'Could not reset your password'));
    }
  }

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
    void this.socket.connect(response.tokens.accessToken);
    return { user, tokens: response.tokens };
  }

  async ensureEncryptionKey(user: User): Promise<void> {
    try {
      if (user.publicKey) {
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
    }
  }

  async logout(): Promise<void> {
    const refreshToken = this.tokenStorage.getRefreshToken();
    if (refreshToken) {
      try {
        await firstValueFrom(this.api.post('/auth/logout', { refreshToken }));
      } catch {
      }
    }
    this.socket.disconnect();
    this.tokenStorage.clear();
    this._user.set(null);
    this._isAuthenticated.set(false);
  }

  get accessToken(): string {
    return this.tokenStorage.getAccessToken();
  }

  async me(): Promise<User | null> {
    const response = await firstValueFrom(this.api.get<{ user: UserDtoData }>('/auth/me'));
    if (!response?.user) {
      return null;
    }
    const user = mapUserDto({ user: response.user });
    this._user.set(user);
    return user;
  }

  setUser(user: User): void {
    this._user.set(user);
  }
}
