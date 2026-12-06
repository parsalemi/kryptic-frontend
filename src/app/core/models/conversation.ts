import { User } from './user';
import { Message } from './message';

export interface Conversation {
  id: string;
  participants: string[]; // user ids
  otherUser?: User;
  lastMessage?: Message;
  unreadCount: number;
  updatedAt: string;
}

export function conversationIdFor(userId: string, otherUserId: string): string {
  return [userId, otherUserId].sort().join(':');
}
