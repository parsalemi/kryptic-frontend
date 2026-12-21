import { PublicUser, UserStatus } from './user';

export type MediaType = 'image' | 'video' | 'audio' | 'file';

export interface MediaMetadata {
  id: string;
  type: MediaType;
  mime: string;
  name: string;
  size: number;
  key: string;
  iv: string;
}

export interface ChatAttachment extends MediaMetadata {
  url?: string;
  loading: boolean;
  error?: string;
}

export interface MessageDto {
  id: string;
  sender_id: string;
  receiver_id: string;
  content: string;
  session_key: string;
  sender_key?: string | null;
  iv: string;
  auth_tag: string;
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

export interface ChatMessage {
  id: string;
  senderId: string;
  text: string;
  createdAt: string;
  isMine: boolean;
  isRead: boolean;
  decryptionFailed?: boolean;
  isResent?: boolean;
  attachment?: ChatAttachment;
}

export type ResendRequestStatus = 'pending' | 'sent' | 'dismissed';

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
  message?: MessageDto;
}

export interface ConversationEntry {
  otherUserId: string;
  otherUser: PublicUser | null;
  lastPreview: string;
  unreadCount: number;
  updatedAt: string;
  savedOnly?: boolean;
}

export interface SendMessagePayload {
  receiverId: string;
  content: string;
  sessionKey: string;
  senderKey?: string;
  resentFromMessageId?: string;
  iv: string;
  authTag: string;
  mediaId?: string;
  mediaType?: MediaType;
}

export interface SendMessageAck {
  ok: boolean;
  messageId?: string;
  code?: string;
  error?: string;
}

export interface SocketMessageEvent {
  message: MessageDto;
  conversationId: string;
}

export interface SocketTypingEvent {
  conversationId: string;
  senderId: string;
}

export interface PresenceUpdateEvent {
  userId: string;
  status: UserStatus;
}

export interface MessageReadEvent {
  messageId: string;
  readerId: string;
  readAt: string;
}

export interface DecodedMessage {
  text: string;
  media?: MediaMetadata;
  decryptionFailed?: boolean;
}

export interface ResendRequestEvent {
  request: ResendRequestDto;
}

export const MESSAGE_ENVELOPE_VERSION = 2;

export const UNDECRYPTABLE_TEXT = '[unable to decrypt]';

export function conversationIdFor(userId: string, otherUserId: string): string {
  return [userId, otherUserId].sort().join(':');
}

export function encodeMediaMessage(text: string, media: MediaMetadata): string {
  return JSON.stringify({
    v: MESSAGE_ENVELOPE_VERSION,
    text,
    media,
  });
}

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
