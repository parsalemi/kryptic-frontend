/**
 * In-memory + persistent storage for JWT tokens.
 *
 * Tokens are held in memory for fast access and mirrored to localStorage so
 * they survive a page refresh. The backend does not issue HttpOnly cookies, so
 * localStorage is the practical choice. In a production app you would encrypt
 * these at rest and/or use short-lived tokens with refresh rotation.
 */
export class TokenStorage {
  private accessToken = '';
  private refreshToken = '';
  private expiresAt = 0; // epoch ms

  constructor(
    private readonly accessTokenKey: string,
    private readonly refreshTokenKey: string,
  ) {
    this.loadFromStorage();
  }

  private loadFromStorage(): void {
    if (typeof localStorage === 'undefined') {
      return;
    }
    try {
      const access = localStorage.getItem(this.accessTokenKey);
      const refresh = localStorage.getItem(this.refreshTokenKey);
      const expiresAt = localStorage.getItem(`${this.accessTokenKey}_expires_at`);
      if (access) {
        this.accessToken = access;
      }
      if (refresh) {
        this.refreshToken = refresh;
      }
      if (expiresAt) {
        this.expiresAt = parseInt(expiresAt, 10) || 0;
      }
    } catch {
      // Ignore storage errors (e.g. private mode quota)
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
      // Ignore storage errors
    }
  }

  set(tokens: AuthTokens, expiresAt?: number): void {
    this.accessToken = tokens.accessToken;
    this.refreshToken = tokens.refreshToken;
    this.expiresAt =
      expiresAt ?? Date.now() + tokens.expiresIn * 1000;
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
      // Ignore
    }
  }
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}
