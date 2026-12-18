import { AvatarId, normaliseAvatarId } from './avatar';

/**
 * User domain model and wire DTOs.
 *
 * The backend stores and returns snake_case fields (`public_key`, `avatar_id`,
 * `two_factor_enabled`). The UI works with camelCase models, so all responses
 * are funnelled through the mapping helpers below.
 *
 * Accounts are username-only: no email address is collected or stored.
 */

export type UserStatus = 'online' | 'offline' | 'away' | 'busy';

/**
 * Account role.
 *
 * - `admin` can open the guarded /admin panel.
 * - `super_admin` is the account configured through ADMIN_USERNAME; it can
 *   additionally add or remove admins.
 */
export type UserRole = 'user' | 'admin' | 'super_admin';

/** True for both admin tiers (panel access). */
export function isAdminRole(role: UserRole | null | undefined): boolean {
  return role === 'admin' || role === 'super_admin';
}

/** A user as seen by someone else (no security settings). */
export interface PublicUser {
  id: string;
  username: string;
  publicKey: string;
  avatarId?: AvatarId;
  status: UserStatus;
  /** ISO timestamp of account creation, when the backend provides it. */
  joinedAt?: string;
}

/** The authenticated user's own profile. */
export interface User extends PublicUser {
  twoFactorEnabled: boolean;
  role: UserRole;
}

/** Raw user object as returned by the backend. */
export interface UserDtoData {
  id: string;
  username: string;
  public_key?: string;
  avatar_id?: string | null;
  role?: string;
  status?: string;
  two_factor_enabled?: boolean;
  created_at?: string;
}

/** Envelope used by /users/me, /users/:id, /auth/login and /auth/register. */
export interface UserDto {
  user: UserDtoData;
}

export interface RegisterDto {
  username: string;
  password: string;
  public_key: string;
}

export interface LoginDto {
  username: string;
  password: string;
}

/** Response from GET /auth/recovery-codes. */
export interface RecoveryCodeStatus {
  remaining: number;
}

/** Response from POST /auth/recovery-codes. Codes are shown only once. */
export interface RecoveryCodesResponse {
  recovery_codes: string[];
}

/** Enrolment material for Google Authenticator and compatible apps. */
export interface TwoFactorSetup {
  /** Base32 secret for manual entry. */
  secret: string;
  otpauthUrl: string;
  /** PNG data URL of the QR code. */
  qrDataUrl: string;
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
    avatarId: normaliseAvatarId(data.avatar_id),
    status: normaliseStatus(data.status),
    ...(data.created_at ? { joinedAt: data.created_at } : {}),
  };
}

function mapRole(role: string | undefined): UserRole {
  if (role === 'super_admin') {
    return 'super_admin';
  }
  return role === 'admin' ? 'admin' : 'user';
}

export function mapUserDto(dto: UserDto): User {
  const data = dto.user;
  return {
    ...mapPublicUser(data),
    twoFactorEnabled: data.two_factor_enabled ?? false,
    role: mapRole(data.role),
  };
}
