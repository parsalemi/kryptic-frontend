import { Injectable } from '@angular/core';
import type { AvatarId } from '../models/avatar';

export interface SavedConversation {
  otherUserId: string;
  username: string;
  avatarId?: AvatarId;
  savedAt: string;
}

export interface SavedConversationInput {
  otherUserId: string;
  username: string;
  avatarId?: AvatarId;
}

interface HiddenConversation {
  otherUserId: string;
  hiddenAt: string;
}

const SAVED_PREFIX = 'kryptic_saved_conversations';
const HIDDEN_PREFIX = 'kryptic_hidden_conversations';
const MAX_SAVED = 100;
const MAX_HIDDEN = 200;

export function savedConversationsKey(userId: string): string {
  return `${SAVED_PREFIX}_${userId}`;
}

export function hiddenConversationsKey(userId: string): string {
  return `${HIDDEN_PREFIX}_${userId}`;
}

function isSavedConversation(value: unknown): value is SavedConversation {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    typeof record['otherUserId'] === 'string' &&
    record['otherUserId'].length > 0 &&
    typeof record['username'] === 'string' &&
    typeof record['savedAt'] === 'string'
  );
}

function isHiddenConversation(value: unknown): value is HiddenConversation {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    typeof record['otherUserId'] === 'string' &&
    record['otherUserId'].length > 0 &&
    typeof record['hiddenAt'] === 'string'
  );
}

// Keeps conversations visible after backend messages expire.
// Message text and encryption keys are never stored here.
@Injectable({ providedIn: 'root' })
export class ConversationStorageService {
  list(userId: string): SavedConversation[] {
    if (!userId) {
      return [];
    }
    const seen = new Set<string>();
    const entries: SavedConversation[] = [];

    for (const entry of this.read(this.savedKey(userId)).filter(isSavedConversation)) {
      if (seen.has(entry.otherUserId)) {
        continue;
      }
      seen.add(entry.otherUserId);
      entries.push(entry);
    }

    return entries.sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  }

  save(userId: string, contact: SavedConversationInput, at: Date | string = new Date()): void {
    if (!userId || !contact.otherUserId || !contact.username) {
      return;
    }

    const requestedAt = this.toIso(at);
    const previous = this.list(userId).find((entry) => entry.otherUserId === contact.otherUserId);
    const savedAt = previous && previous.savedAt > requestedAt ? previous.savedAt : requestedAt;

    const entries = this.list(userId).filter((entry) => entry.otherUserId !== contact.otherUserId);
    entries.unshift({
      otherUserId: contact.otherUserId,
      username: contact.username,
      ...(contact.avatarId ? { avatarId: contact.avatarId } : {}),
      savedAt,
    });
    this.write(this.savedKey(userId), entries.slice(0, MAX_SAVED));
    this.unhide(userId, contact.otherUserId);
  }

  remove(userId: string, otherUserId: string): void {
    if (!userId || !otherUserId) {
      return;
    }
    const entries = this.list(userId).filter((entry) => entry.otherUserId !== otherUserId);
    this.write(this.savedKey(userId), entries);
  }

  hide(userId: string, otherUserId: string, at: Date | string = new Date()): void {
    if (!userId || !otherUserId) {
      return;
    }
    this.remove(userId, otherUserId);

    const hidden = this.hidden(userId).filter((entry) => entry.otherUserId !== otherUserId);
    hidden.push({ otherUserId, hiddenAt: this.toIso(at) });
    this.write(this.hiddenKey(userId), hidden.slice(-MAX_HIDDEN));
  }

  unhide(userId: string, otherUserId: string): void {
    if (!userId || !otherUserId) {
      return;
    }
    const hidden = this.hidden(userId);
    const remaining = hidden.filter((entry) => entry.otherUserId !== otherUserId);
    if (remaining.length !== hidden.length) {
      this.write(this.hiddenKey(userId), remaining);
    }
  }

  hiddenAt(userId: string): Map<string, string> {
    const result = new Map<string, string>();
    if (!userId) {
      return result;
    }
    for (const entry of this.hidden(userId)) {
      result.set(entry.otherUserId, entry.hiddenAt);
    }
    return result;
  }

  private hidden(userId: string): HiddenConversation[] {
    return this.read(this.hiddenKey(userId)).filter(isHiddenConversation);
  }

  private savedKey(userId: string): string {
    return savedConversationsKey(userId);
  }

  private hiddenKey(userId: string): string {
    return hiddenConversationsKey(userId);
  }

  private read(key: string): unknown[] {
    if (typeof localStorage === 'undefined') {
      return [];
    }
    try {
      const raw = localStorage.getItem(key);
      if (!raw) {
        return [];
      }
      const parsed: unknown = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  private write(key: string, value: unknown[]): void {
    if (typeof localStorage === 'undefined') {
      return;
    }
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
    }
  }

  private toIso(value: Date | string): string {
    const date = value instanceof Date ? value : new Date(value);
    return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString();
  }
}
