export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

export interface AuthResponse {
  user: any;
  tokens: AuthTokens;
  requiresTwoFactor?: boolean;
  twoFactorSessionId?: string;
}

export interface MeResponse {
  user: any;
}
