/**
 * Domain model for a user (camelCase, used by the UI).
 * Wire format from the backend uses snake_case and is mapped at the API layer.
 */
export interface User {
  id: string;
  username: string;
  email: string;
  publicKey: string;
  avatarUrl?: string;
  status: 'online' | 'offline' | 'away' | 'busy';
  twoFactorEnabled: boolean;
  lastSeenAt?: string;
}

export interface UserProfile extends User {}

/** Wire format (snake_case) as returned/accepted by the backend. */
export interface UserDto {
  id: string;
  username: string;
  email: string;
  public_key: string;
  avatar_url?: string;
  status: string;
  two_factor_enabled: boolean;
  last_seen_at?: string;
}

export interface RegisterDto {
  username: string;
  email: string;
  password: string;
  public_key: string;
}

export interface LoginDto {
  email: string;
  password: string;
  two_factor_code?: string;
}

export function mapUserDto(dto: UserDto): User {
  return {
    id: dto.id,
    username: dto.username,
    email: dto.email,
    publicKey: dto.public_key,
    avatarUrl: dto.avatar_url,
    status: dto.status as User['status'],
    twoFactorEnabled: dto.two_factor_enabled,
    lastSeenAt: dto.last_seen_at,
  };
}
