/**
 * User domain model and wire DTOs.
 *
 * The backend stores and returns snake_case fields (`public_key`, `avatar_url`,
 * `two_factor_enabled`). The UI works with camelCase models, so all responses
 * are funnelled through the mapping helpers below.
 */

export type UserStatus = 'online' | 'offline' | 'away' | 'busy';

/** A user as seen by someone else (no email / security settings). */
export interface PublicUser {
  id: string;
  username: string;
  publicKey: string;
  avatarUrl?: string;
  status: UserStatus;
}

/** The authenticated user's own profile. */
export interface User extends PublicUser {
  email: string;
  twoFactorEnabled: boolean;
}

/** Raw user object as returned by the backend. */
export interface UserDtoData {
  id: string;
  username: string;
  email?: string;
  public_key?: string;
  avatar_url?: string;
  status?: string;
  two_factor_enabled?: boolean;
}

/** Envelope used by /users/me, /users/:id, /auth/login and /auth/register. */
export interface UserDto {
  user: UserDtoData;
}

export interface RegisterDto {
  username: string;
  email: string;
  password: string;
  public_key: string;
}

export interface LoginDto {
  /** Email address or username. */
  identifier: string;
  password: string;
}

function normaliseStatus(status: string | undefined): UserStatus {
  if (status === 'online' || status === 'away' || status === 'busy') {
    return status;
  }
  return 'offline';
}

export function mapPublicUser(data: UserDtoData): PublicUser {
  return {
    id: data.id,
    username: data.username,
    publicKey: data.public_key ?? '',
    avatarUrl: data.avatar_url,
    status: normaliseStatus(data.status),
  };
}

export function mapUserDto(dto: UserDto): User {
  const data = dto.user;
  return {
    ...mapPublicUser(data),
    email: data.email ?? '',
    twoFactorEnabled: data.two_factor_enabled ?? false,
  };
}
