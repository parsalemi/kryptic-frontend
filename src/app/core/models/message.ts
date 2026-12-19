import { PublicUser, UserStatus } from './user';

/**
 * Message domain model and wire DTOs.
 *
 * Backend uses snake_case fields. Frontend uses camelCase internally.
 * Encryption (hybrid, handled client-side via Web Crypto):
 *   - Content: AES-256-GCM ciphertext (base64)
 *   - Session key: RSA-4096 OAEP/SHA-256 wrapped with recipient's public key (base64)
 *
 * Media messages keep their metadata inside the encrypted content envelope, so
 * the backend never sees file names, MIME types, media keys or IVs.
 */

export type MediaType = 'image' | 'video' | 'audio' | 'file';

/** Metadata needed to download and decrypt one media attachment. */
export interface MediaMetadata {
  id: string;
  type: MediaType;
  mime: string;
  name: string;
  size: number;
  /** Base64 AES-256-GCM key for the file bytes. */
  key: string;
  /** Base64 AES-GCM IV for the file bytes. */
  iv: string;
}

/** A media attachment rendered in the conversation view. */
export interface ChatAttachment extends MediaMetadata {
  /** Blob URL after the encrypted file has been downloaded and decrypted. */
  url?: string;
  loading: boolean;
  error?: string;
}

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
  /** Source message when this is a re-encrypted resend. */
  resent_from_message_id?: string | null;
  is_deleted?: boolean;
  media_id?: string | null;
  media_type?: MediaType | null;
  media_path?: string | null;
  media_enc_key?: string | null;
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
  /** True when decryption failed (the bubble shows the unable-to-decrypt state). */
  decryptionFailed?: boolean;
  /** True when this row is a resend of an older unreadable message. */
  isResent?: boolean;
  attachment?: ChatAttachment;
}

export type ResendRequestStatus = 'pending' | 'sent' | 'dismissed';

/** A request asking a sender to re-encrypt a message for the recipient's new key. */
export interface ResendRequestDto {
  id: string;
  message_id: string;
  requester_id: string;
  requester_username?: string | null;
  sender_id: string;
  status: ResendRequestStatus;
  created_at: string;
  updated_at: string;
  resolved_at?: string | null;
  /** Source message, included in sender pending lists/events. */
  message?: MessageDto;
}

/** A conversation list row. */
export interface ConversationEntry {
  otherUserId: string;
  otherUser: PublicUser | null;
  lastPreview: string;
  unreadCount: number;
  updatedAt: string;
  /** True when the row comes from the local saved list (server messages are gone). */
  savedOnly?: boolean;
}

/** Encrypted payload sent through Socket.io. */
export interface SendMessagePayload {
  receiverId: string;
  content: string;
  sessionKey: string;
  /** Session key wrapped with the sender's own public key (for history). */
  senderKey?: string;
  /** Original message id when re-encrypting a resend request. */
  resentFromMessageId?: string;
  iv: string;
  authTag: string;
  /** Uploaded encrypted file id (POST /media). */
  mediaId?: string;
  mediaType?: MediaType;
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

/** Decrypted message content (plain text or media envelope). */
export interface DecodedMessage {
  text: string;
  media?: MediaMetadata;
  decryptionFailed?: boolean;
}

/** Payload of the resend-request socket events. */
export interface ResendRequestEvent {
  request: ResendRequestDto;
}

export const MESSAGE_ENVELOPE_VERSION = 2;

/** Placeholder shown when a message cannot be decrypted with the current key. */
export const UNDECRYPTABLE_TEXT = '[unable to decrypt]';

export function conversationIdFor(userId: string, otherUserId: string): string {
  return [userId, otherUserId].sort().join(':');
}

/** Build the encrypted plaintext for a message that carries a media file. */
export function encodeMediaMessage(text: string, media: MediaMetadata): string {
  return JSON.stringify({
    v: MESSAGE_ENVELOPE_VERSION,
    text,
    media,
  });
}

/**
 * Decode decrypted content.
 *
 * Text-only messages remain plain text. Media messages are a versioned JSON
 * envelope; anything that is not a valid envelope is treated as plain text so
 * history written by older versions still renders.
 */
export function decodeMessage(plaintext: string): DecodedMessage {
  if (!plaintext.startsWith('{')) {
    return { text: plaintext };
  }

  try {
    const parsed: unknown = JSON.parse(plaintext);
    if (!isRecord(parsed) || parsed['v'] !== MESSAGE_ENVELOPE_VERSION) {
      return { text: plaintext };
    }

    const text = typeof parsed['text'] === 'string' ? parsed['text'] : '';
    const media = parseMediaMetadata(parsed['media']);
    return media ? { text, media } : { text };
  } catch {
    return { text: plaintext };
  }
}

/** Short label used in the conversation list for the last message. */
export function mediaPreviewText(text: string, mediaType?: MediaType): string {
  const trimmed = text.trim();

  if (mediaType) {
    if (mediaType === 'file') {
      return trimmed ? `📄 ${truncate(trimmed, 34)}` : '📄 File';
    }
    const icon =
      mediaType === 'image' ? '📷' : mediaType === 'video' ? '🎬' : '🎤';
    const label =
      mediaType === 'image' ? 'Photo' : mediaType === 'video' ? 'Video' : 'Audio';
    return trimmed ? `${icon} ${truncate(trimmed, 34)}` : `${icon} ${label}`;
  }

  return trimmed ? truncate(trimmed, 40) : 'Encrypted message';
}

function parseMediaMetadata(value: unknown): MediaMetadata | null {
  if (!isRecord(value)) {
    return null;
  }

  const id = value['id'];
  const type = value['type'];
  const mime = value['mime'];
  const name = value['name'];
  const size = value['size'];
  const key = value['key'];
  const iv = value['iv'];

  if (
    typeof id !== 'string' ||
    !isMediaType(type) ||
    typeof mime !== 'string' ||
    typeof name !== 'string' ||
    typeof size !== 'number' ||
    typeof key !== 'string' ||
    typeof iv !== 'string' ||
    !id ||
    !key ||
    !iv
  ) {
    return null;
  }

  return { id, type, mime, name, size, key, iv };
}

function isMediaType(value: unknown): value is MediaType {
  return (
    value === 'image' ||
    value === 'video' ||
    value === 'audio' ||
    value === 'file'
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function truncate(value: string, maxLength: number): string {
  return value.length > maxLength ? `${value.slice(0, maxLength)}…` : value;
}
