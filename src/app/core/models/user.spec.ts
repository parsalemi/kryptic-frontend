import { describe, expect, it } from 'vitest';
import { mapPublicUser, mapUserDto } from './user';

describe('user mapping', () => {
  it('maps a validated avatar id and joined date', () => {
    const user = mapPublicUser({
      id: 'user-1',
      username: 'alice',
      public_key: '-----BEGIN PUBLIC KEY-----',
      avatar_id: 'vault',
      status: 'away',
      created_at: '2026-12-13T10:00:00.000Z',
    });

    expect(user.avatarId).toBe('vault');
    expect(user.joinedAt).toBe('2026-12-13T10:00:00.000Z');
    expect(user.status).toBe('away');
  });

  it('drops an unknown avatar id so the initials fallback renders', () => {
    const user = mapPublicUser({
      id: 'user-2',
      username: 'bob',
      avatar_id: 'https://evil.example/avatar.svg',
    });

    expect(user.avatarId).toBeUndefined();
  });

  it('treats a cleared avatar as the initials fallback', () => {
    const user = mapPublicUser({
      id: 'user-4',
      username: 'dave',
      avatar_id: null,
    });

    expect(user.avatarId).toBeUndefined();
  });

  it('maps own-profile security settings while keeping public fields', () => {
    const user = mapUserDto({
      user: {
        id: 'user-3',
        username: 'carol',
        public_key: 'key',
        avatar_id: 'signal',
        status: 'online',
        two_factor_enabled: true,
      },
    });

    expect(user.avatarId).toBe('signal');
    expect(user.twoFactorEnabled).toBe(true);
  });
});
