/** Metadata stored alongside an encrypted file envelope. */
export interface EncryptedFileMetadata {
  name: string;
  mime: string;
  size: number;
}

/**
 * Parsed shape of a copyable Kryptic block. Also accepts the raw admin message
 * envelope shape (`session_key`, `auth_tag`) for message blocks.
 */
export interface EncryptedPayload {
  kind: 'message' | 'file';
  content: string;
  sessionKey: string;
  iv: string;
  authTag: string;
  file?: EncryptedFileMetadata;
}

const MAX_FILE_NAME_LENGTH = 180;
const DEFAULT_MIME = 'application/octet-stream';
const MIME_PATTERN = /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/;

function readString(source: Record<string, unknown>, ...keys: string[]): string {
  for (const key of keys) {
    const value = source[key];
    if (typeof value === 'string' && value.trim()) {
      return value.trim();
    }
  }
  return '';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/** Normalize a MIME type; unknown or malformed types fall back to octet-stream. */
export function normalizeMimeType(raw: string): string {
  const base = raw.split(';', 1)[0].trim().toLowerCase();
  return MIME_PATTERN.test(base) ? base : DEFAULT_MIME;
}

/** Strip unsafe path/control characters before using a name for downloads. */
export function sanitizeFileName(raw: string): string {
  const cleaned = raw
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[. ]+/, '')
    .replace(/[. ]+$/, '')
    .slice(0, MAX_FILE_NAME_LENGTH);
  return cleaned || 'encrypted-file';
}

/**
 * Additional authenticated data binding file name, MIME and size to the
 * ciphertext. The AES-GCM tag rejects a block if any of these are altered.
 */
export function encryptedFileAad(file: EncryptedFileMetadata): Uint8Array {
  return new TextEncoder().encode(
    JSON.stringify({ name: file.name, mime: file.mime, size: file.size }),
  );
}

/**
 * Parse an encrypted message or file envelope. File envelopes must include a
 * safe non-negative integer size and a file name.
 */
export function parseEncryptedPayload(raw: string): EncryptedPayload | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.trim());
  } catch {
    return null;
  }
  if (!isRecord(parsed)) {
    return null;
  }

  const base = {
    content: readString(parsed, 'content', 'ciphertext', 'cipher_text'),
    sessionKey: readString(parsed, 'sessionKey', 'session_key'),
    iv: readString(parsed, 'iv'),
    authTag: readString(parsed, 'authTag', 'auth_tag', 'tag'),
  };
  if (!base.content || !base.sessionKey || !base.iv || !base.authTag) {
    return null;
  }

  if (parsed['type'] === 'kryptic-encrypted-file') {
    const rawName = readString(parsed, 'fileName', 'file_name');
    const rawSize = parsed['fileSize'] ?? parsed['file_size'];
    if (
      !rawName ||
      typeof rawSize !== 'number' ||
      !Number.isFinite(rawSize) ||
      !Number.isInteger(rawSize) ||
      rawSize < 0
    ) {
      return null;
    }
    return {
      ...base,
      kind: 'file',
      file: {
        name: sanitizeFileName(rawName),
        mime: normalizeMimeType(readString(parsed, 'mimeType', 'mime_type', 'mime')),
        size: rawSize,
      },
    };
  }

  return { ...base, kind: 'message' };
}
