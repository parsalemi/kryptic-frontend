/**
 * Domain model for a chat message (camelCase).
 * The backend stores/wires fields in snake_case; mapping happens in the API layer.
 *
 * Encryption (hybrid, handled client-side):
 *   content        - AES-256-GCM ciphertext (base64)
 *   sessionKey     - session key wrapped with recipient's RSA public key (base64)
 *   iv             - AES IV (base64)
 *   authTag        - AES-GCM authentication tag (base64)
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

export interface MessageEvent {
  message: Message;
  conversationId: string;
}

export function mapMessageDto(dto: any, currentUserId: string): Message {
  const isSender = dto.sender_id === currentUserId;
  return {
    id: dto.id,
    conversationId: [dto.sender_id, dto.receiver_id].sort().join(':'),
    senderId: dto.sender_id,
    receiverId: dto.receiver_id,
    content: dto.content,
    encrypted: true,
    sessionKey: dto.session_key,
    iv: dto.iv,
    authTag: dto.auth_tag,
    mediaType: dto.media_type,
    mediaUrl: dto.media_path,
    isRead: dto.is_read,
    readAt: dto.read_at,
    isDelivered: dto.is_delivered,
    deliveredAt: dto.delivered_at,
    createdAt: dto.created_at,
    updatedAt: dto.updated_at,
    // Decrypted plaintext is filled in by the crypto service after decryption.
  } as Message;
}
