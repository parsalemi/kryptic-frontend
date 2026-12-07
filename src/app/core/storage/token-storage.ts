import { Injectable, inject } from '@angular/core';
import { ENVIRONMENT, Environment } from '../config/env.token';

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

/**
 * Persistent token storage (localStorage + memory mirror).
 *
 * Key names come from the environment config so there are no plain-string
 * constructor parameters that Angular's DI cannot resolve.
 */
@Injectable({ providedIn: 'root' })
export class TokenStorage {
  private readonly env = inject(ENVIRONMENT);
  private accessToken = '';
  private refreshToken = '';
  private expiresAt = 0;

  constructor() {
    this.load();
  }

  private load(): void {
    if (typeof localStorage === 'undefined') {
      return;
    }
    try {
      const access = localStorage.getItem(this.env.accessTokenKey);
      const refresh = localStorage.getItem(this.env.refreshTokenKey);
      const at = localStorage.getItem(`${this.env.accessTokenKey}_expires_at`);
      if (access) this.accessToken = access;
      if (refresh) this.refreshToken = refresh;
      if (at) this.expiresAt = parseInt(at, 10) || 0;
    } catch {
      /* ignore storage errors */
    }
  }

  private persist(): void {
    if (typeof localStorage === 'undefined') {
      return;
    }
    try {
      localStorage.setItem(this.env.accessTokenKey, this.accessToken);
      localStorage.setItem(this.env.refreshTokenKey, this.refreshToken);
      localStorage.setItem(
        `${this.env.accessTokenKey}_expires_at`,
        String(this.expiresAt),
      );
    } catch {
      /* ignore */
    }
  }

  set(tokens: AuthTokens, expiresAt?: number): void {
    this.accessToken = tokens.accessToken;
    this.refreshToken = tokens.refreshToken;
    this.expiresAt = expiresAt ?? Date.now() + tokens.expiresIn * 1000;
    this.persist();
  }

  getAccessToken(): string {
    return this.accessToken;
  }

  getRefreshToken(): string {
    return this.refreshToken;
  }

  getExpiresAt(): number {
    return this.expiresAt;
  }

  isExpired(bufferMs = 0): boolean {
    return Date.now() >= this.expiresAt - bufferMs;
  }

  clear(): void {
    this.accessToken = '';
    this.refreshToken = '';
    this.expiresAt = 0;
    if (typeof localStorage === 'undefined') {
      return;
    }
    try {
      localStorage.removeItem(this.env.accessTokenKey);
      localStorage.removeItem(this.env.refreshTokenKey);
      localStorage.removeItem(`${this.env.accessTokenKey}_expires_at`);
    } catch {
      /* ignore */
    }
  }
}
