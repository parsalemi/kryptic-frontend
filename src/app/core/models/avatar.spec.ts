import { describe, expect, it } from 'vitest';
import {
  AVATAR_IDS,
  AVATAR_OPTIONS,
  avatarSrc,
  DEFAULT_AVATAR_ID,
  isAvatarId,
  normaliseAvatarId,
} from './avatar';

describe('avatar model', () => {
  it('exposes one picker option per supported id', () => {
    expect(AVATAR_OPTIONS.map((option) => option.id)).toEqual([...AVATAR_IDS]);
  });

  it('accepts only the bundled ids', () => {
    for (const id of AVATAR_IDS) {
      expect(isAvatarId(id)).toBe(true);
    }
    expect(isAvatarId('../../etc/passwd')).toBe(false);
    expect(isAvatarId(undefined)).toBe(false);
    expect(isAvatarId(42)).toBe(false);
  });

  it('normalises unknown values to no avatar (initials fallback)', () => {
    expect(normaliseAvatarId('vault')).toBe('vault');
    expect(normaliseAvatarId('not-an-avatar')).toBeUndefined();
    expect(normaliseAvatarId(null)).toBeUndefined();
  });

  it('builds only local asset paths', () => {
    expect(avatarSrc(DEFAULT_AVATAR_ID)).toBe(`avatars/${DEFAULT_AVATAR_ID}.svg`);
    expect(avatarSrc('https://example.com/tracker.svg')).toBe('');
    expect(avatarSrc(undefined)).toBe('');
  });
});
