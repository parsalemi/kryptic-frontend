import { beforeEach, describe, expect, it } from 'vitest';
import {
  ConversationStorageService,
  hiddenConversationsKey,
  savedConversationsKey,
} from './conversation-storage';

const USER_A = 'user-a';
const USER_B = 'user-b';

describe('ConversationStorageService', () => {
  let service: ConversationStorageService;

  beforeEach(() => {
    localStorage.clear();
    service = new ConversationStorageService();
  });

  it('saves partners newest first without duplicating them', () => {
    service.save(USER_A, { otherUserId: 'bob', username: 'bob' }, '2026-01-01T10:00:00.000Z');
    service.save(USER_A, { otherUserId: 'carol', username: 'carol' }, '2026-01-02T10:00:00.000Z');
    service.save(USER_A, { otherUserId: 'bob', username: 'bobby' }, '2026-01-03T10:00:00.000Z');

    expect(service.list(USER_A)).toEqual([
      {
        otherUserId: 'bob',
        username: 'bobby',
        savedAt: '2026-01-03T10:00:00.000Z',
      },
      {
        otherUserId: 'carol',
        username: 'carol',
        savedAt: '2026-01-02T10:00:00.000Z',
      },
    ]);
  });

  it('does not move a partner backwards when older activity is merged', () => {
    service.save(USER_A, { otherUserId: 'bob', username: 'bob' }, '2026-01-05T10:00:00.000Z');
    service.save(USER_A, { otherUserId: 'bob', username: 'bob' }, '2026-01-01T10:00:00.000Z');

    expect(service.list(USER_A)[0].savedAt).toBe('2026-01-05T10:00:00.000Z');
  });

  it('keeps accounts isolated', () => {
    service.save(USER_A, { otherUserId: 'bob', username: 'bob' });
    service.save(USER_B, { otherUserId: 'carol', username: 'carol' });

    expect(service.list(USER_A).map((entry) => entry.otherUserId)).toEqual(['bob']);
    expect(service.list(USER_B).map((entry) => entry.otherUserId)).toEqual(['carol']);
  });

  it('hides a partner without touching the stored messages list', () => {
    service.save(USER_A, { otherUserId: 'bob', username: 'bob' }, '2026-01-01T10:00:00.000Z');
    service.hide(USER_A, 'bob', '2026-01-01T10:00:00.000Z');

    expect(service.list(USER_A)).toEqual([]);
    expect(service.hiddenAt(USER_A).get('bob')).toBe('2026-01-01T10:00:00.000Z');
    expect(localStorage.getItem(savedConversationsKey(USER_A))).toBe('[]');
    expect(localStorage.getItem(hiddenConversationsKey(USER_A))).toContain('bob');
  });

  it('unhides a partner when they become active again', () => {
    service.save(USER_A, { otherUserId: 'bob', username: 'bob' }, '2026-01-01T10:00:00.000Z');
    service.hide(USER_A, 'bob', '2026-01-01T10:00:00.000Z');
    service.save(USER_A, { otherUserId: 'bob', username: 'bob' }, '2026-01-02T10:00:00.000Z');

    expect(service.hiddenAt(USER_A).has('bob')).toBe(false);
    expect(service.list(USER_A)).toHaveLength(1);
  });

  it('removes only the requested partner', () => {
    service.save(USER_A, { otherUserId: 'bob', username: 'bob' });
    service.save(USER_A, { otherUserId: 'carol', username: 'carol' });
    service.remove(USER_A, 'bob');

    expect(service.list(USER_A).map((entry) => entry.otherUserId)).toEqual(['carol']);
  });

  it('ignores corrupted storage instead of throwing', () => {
    localStorage.setItem(savedConversationsKey(USER_A), '{not-json');
    localStorage.setItem(hiddenConversationsKey(USER_A), '{"nope":true}');

    expect(service.list(USER_A)).toEqual([]);
    expect(service.hiddenAt(USER_A).size).toBe(0);
  });
});
