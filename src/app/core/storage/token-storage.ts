import { Injectable, inject } from '@angular/core';
import { ENVIRONMENT } from '../config/env.token';

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}

@Injectable({ providedIn: 'root' })
export class TokenStorage {
  private readonly env = inject(ENVIRONMENT);
  private accessToken = '';
  private refreshToken = '';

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
      if (access) this.accessToken = access;
      if (refresh) this.refreshToken = refresh;
    } catch {
    }
  }

  private persist(): void {
    if (typeof localStorage === 'undefined') {
      return;
    }
    try {
      localStorage.setItem(this.env.accessTokenKey, this.accessToken);
      localStorage.setItem(this.env.refreshTokenKey, this.refreshToken);
    } catch {
    }
  }

  set(tokens: AuthTokens): void {
    this.accessToken = tokens.accessToken;
    this.refreshToken = tokens.refreshToken;
    this.persist();
  }

  getAccessToken(): string {
    return this.accessToken;
  }

  getRefreshToken(): string {
    return this.refreshToken;
  }

  clear(): void {
    this.accessToken = '';
    this.refreshToken = '';
    if (typeof localStorage === 'undefined') {
      return;
    }
    try {
      localStorage.removeItem(this.env.accessTokenKey);
      localStorage.removeItem(this.env.refreshTokenKey);
      localStorage.removeItem(`${this.env.accessTokenKey}_expires_at`);
    } catch {
    }
  }
}
