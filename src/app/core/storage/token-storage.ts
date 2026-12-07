export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

/**
 * Persistent token storage (localStorage + memory mirror).
 */
export class TokenStorage {
  private accessToken = '';
  private refreshToken = '';
  private expiresAt = 0;

  constructor(
    private readonly accessTokenKey: string,
    private readonly refreshTokenKey: string,
  ) {
    this.load();
  }

  private load(): void {
    if (typeof localStorage === 'undefined') {
      return;
    }
    try {
      const access = localStorage.getItem(this.accessTokenKey);
      const refresh = localStorage.getItem(this.refreshTokenKey);
      const at = localStorage.getItem(`${this.accessTokenKey}_expires_at`);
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
      localStorage.setItem(this.accessTokenKey, this.accessToken);
      localStorage.setItem(this.refreshTokenKey, this.refreshToken);
      localStorage.setItem(`${this.accessTokenKey}_expires_at`, String(this.expiresAt));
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
      localStorage.removeItem(this.accessTokenKey);
      localStorage.removeItem(this.refreshTokenKey);
      localStorage.removeItem(`${this.accessTokenKey}_expires_at`);
    } catch {
      /* ignore */
    }
  }
}
