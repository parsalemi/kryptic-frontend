import { PublicUser, UserStatus } from './user';

/**
 * Message domain model and wire DTOs.
 *
 * Backend uses snake_case fields. Frontend uses camelCase internally.
 * Encryption (hybrid, handled client-side via Web Crypto):
 *   - Content: AES-256-GCM ciphertext (base64)
 *   - Session key: RSA-4096 OAEP/SHA-256 wrapped with recipient's public key (base64)
 */

/** Raw message row as returned by the backend (REST and Socket.io). */
export interface MessageDto {
  id: string;
  sender_id: string;
  receiver_id: string;
  content: string;
  session_key: string;
  sender_key?: string | null;
  iv: string;
  auth_tag: string;
  media_id?: string;
  media_type?: 'image' | 'video' | 'audio';
  media_path?: string;
  media_enc_key?: string;
  is_read: boolean;
  read_at?: string | null;
  is_delivered: boolean;
  delivered_at?: string | null;
  created_at: string;
  updated_at: string;
}

/** A message ready to render in the conversation view. */
export interface ChatMessage {
  id: string;
  senderId: string;
  text: string;
  createdAt: string;
  isMine: boolean;
  isRead: boolean;
}

/** A conversation list row. */
export interface ConversationEntry {
  otherUserId: string;
  otherUser: PublicUser | null;
  lastPreview: string;
  unreadCount: number;
  updatedAt: string;
}

/** Encrypted payload sent through Socket.io. */
export interface SendMessagePayload {
  receiverId: string;
  content: string;
  sessionKey: string;
  /** Session key wrapped with the sender's own public key (for history). */
  senderKey?: string;
  iv: string;
  authTag: string;
}

/** Acknowledgement returned by the `send_message` socket handler. */
export interface SendMessageAck {
  ok: boolean;
  messageId?: string;
  error?: string;
}

/** Payload of `message_received` / `new_message` socket events. */
export interface SocketMessageEvent {
  message: MessageDto;
  conversationId: string;
}

/** Payload of `typing_start` / `typing_stop` socket events. */
export interface SocketTypingEvent {
  conversationId: string;
  senderId: string;
}

/** Payload of the `presence_update` socket event. */
export interface PresenceUpdateEvent {
  userId: string;
  status: UserStatus;
}

/** Payload of the `message_read` socket event (live read receipt). */
export interface MessageReadEvent {
  messageId: string;
  readerId: string;
  readAt: string;
}

export function conversationIdFor(userId: string, otherUserId: string): string {
  return [userId, otherUserId].sort().join(':');
}
