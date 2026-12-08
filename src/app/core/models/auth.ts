import { UserDtoData } from './user';

/** Shared authentication response types (wire shapes). */
export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

export interface AuthResponse {
  user: UserDtoData;
  tokens: AuthTokens;
  requiresTwoFactor?: boolean;
  twoFactorSessionId?: string;
}

export interface MeResponse {
  user: UserDtoData;
}
