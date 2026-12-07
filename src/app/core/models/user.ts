export interface User {
  id: string;
  username: string;
  email: string;
  publicKey: string;
  avatarUrl?: string;
  status: 'online' | 'offline' | 'away' | 'busy';
  twoFactorEnabled: boolean;
}

export interface UserDto {
  id: string;
  username: string;
  email: string;
  public_key: string;
  avatar_url?: string;
  status: string;
  two_factor_enabled: boolean;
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
}

export function mapUserDto(dto: UserDto): User {
  return {
    id: dto.id,
    username: dto.username,
    email: dto.email,
    publicKey: dto.public_key,
    avatarUrl: dto.avatar_url,
    status: (dto.status as User['status']) || 'offline',
    twoFactorEnabled: dto.two_factor_enabled,
  };
}
