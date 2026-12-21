import { AvatarId, normaliseAvatarId } from './avatar';

export type UserStatus = 'online' | 'offline' | 'away' | 'busy';

export type UserRole = 'user' | 'admin' | 'super_admin';

export function isAdminRole(role: UserRole | null | undefined): boolean {
  return role === 'admin' || role === 'super_admin';
}

export interface PublicUser {
  id: string;
  username: string;
  publicKey: string;
  avatarId?: AvatarId;
  status: UserStatus;
  joinedAt?: string;
}

export interface User extends PublicUser {
  twoFactorEnabled: boolean;
  role: UserRole;
}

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

export interface RecoveryCodeStatus {
  remaining: number;
}

export interface RecoveryCodesResponse {
  recovery_codes: string[];
}

export interface TwoFactorSetup {
  secret: string;
  otpauthUrl: string;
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
