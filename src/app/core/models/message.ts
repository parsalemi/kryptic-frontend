/**
 * Message domain model and wire DTOs.
 *
 * Backend uses snake_case fields. Frontend uses camelCase internally.
 * Encryption (hybrid, handled client-side via Web Crypto):
 *   - Content: AES-256-GCM ciphertext (base64)
 *   - Session key: RSA-4096 OAEP/SHA-256 wrapped with recipient's public key (base64)
 */
export interface Message {
  id: string;
  conversationId: string;
  senderId: string;
  receiverId: string;
  content: string; // decrypted plaintext (UI) / ciphertext (wire)
  encrypted: boolean;
  sessionKey?: string; // RSA-wrapped session key (base64, wire only)
  iv?: string; // AES IV (base64, wire only)
  authTag?: string; // AES-GCM auth tag (base64, wire only)
  mediaType?: 'image' | 'video' | 'audio';
  mediaUrl?: string;
  isRead: boolean;
  readAt?: string;
  isDelivered: boolean;
  deliveredAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SendMessageDto {
  receiverId: string;
  content: string; // AES-GCM ciphertext (base64)
  sessionKey: string; // RSA-wrapped session key (base64)
  iv: string; // base64
  authTag: string; // base64
  mediaType?: 'image' | 'video' | 'audio';
  mediaUrl?: string;
  mediaEncKey?: string;
}

export interface Conversation {
  id: string;
  participants: string[];
  otherUser?: any;
  lastMessage?: Message;
  unreadCount: number;
  updatedAt: string;
}

export function conversationIdFor(userId: string, otherUserId: string): string {
  return [userId, otherUserId].sort().join(':');
}
