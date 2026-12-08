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
  user: {
    id: string;
    username: string;
    email: string;
    public_key: string;
    avatar_url?: string;
    status: string;
    two_factor_enabled: boolean;
  }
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
  let res = dto.user;
  return {
    id: res.id,
    username: res.username,
    email: res.email,
    publicKey: res.public_key,
    avatarUrl: res.avatar_url,
    status: (res.status as User['status']) || 'offline',
    twoFactorEnabled: res.two_factor_enabled,
  };
}
