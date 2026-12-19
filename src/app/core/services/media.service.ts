import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ApiService } from './api.service';
import { EncryptionService } from './encryption.service';
import { MediaMetadata, MediaType } from '../models/message';

/** Must match the backend's MEDIA.MAX_FILE_SIZE_BYTES. */
export const MAX_MEDIA_BYTES = 50 * 1024 * 1024;

/** MIME map for the user-friendly, safe file types accepted in chat. */
const EXTENSION_MIME: Readonly<Record<string, string>> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  bmp: 'image/bmp',
  svg: 'image/svg+xml',
  heic: 'image/heic',
  heif: 'image/heif',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  m4v: 'video/x-m4v',
  ogv: 'video/ogg',
  mkv: 'video/x-matroska',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  flac: 'audio/flac',
  opus: 'audio/opus',
  weba: 'audio/webm',
  txt: 'text/plain',
  md: 'text/markdown',
  markdown: 'text/markdown',
  csv: 'text/csv',
  tsv: 'text/tab-separated-values',
  json: 'application/json',
  xml: 'application/xml',
  yaml: 'application/yaml',
  yml: 'application/yaml',
  log: 'text/plain',
  rtf: 'application/rtf',
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  odt: 'application/vnd.oasis.opendocument.text',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  odp: 'application/vnd.oasis.opendocument.presentation',
  epub: 'application/epub+zip',
  zip: 'application/zip',
  '7z': 'application/x-7z-compressed',
  rar: 'application/vnd.rar',
  tar: 'application/x-tar',
  gz: 'application/gzip',
  tgz: 'application/gzip',
  bin: 'application/octet-stream',
};

const SAFE_MIME_TYPES = new Set(Object.values(EXTENSION_MIME));

/** Extensions offered by the chat composer's file picker. */
export const SAFE_FILE_ACCEPT = Object.keys(EXTENSION_MIME)
  .map((extension) => `.${extension}`)
  .join(',');

/** @deprecated use SAFE_FILE_ACCEPT. Kept for existing imports. */
export const MEDIA_ACCEPT = SAFE_FILE_ACCEPT;
export const ATTACHMENT_ACCEPT = SAFE_FILE_ACCEPT;

interface MediaUploadResponse {
  id: string;
  type: MediaType;
  size: number;
}

/**
 * Client-side attachment pipeline.
 *
 * Encrypts the file locally, uploads only ciphertext, and (on the receiving
 * side) downloads + decrypts the bytes for rendering or download.
 */
@Injectable({ providedIn: 'root' })
export class MediaService {
  private readonly api = inject(ApiService);
  private readonly encryption = inject(EncryptionService);

  /**
   * Encrypt a file and upload it. The returned metadata goes inside the
   * encrypted message envelope; the attachment key never reaches the server.
   */
  async encryptAndUpload(file: File): Promise<MediaMetadata> {
    const type = resolveMediaType(file);
    if (!type) {
      throw new Error(
        'Unsupported file type. Choose a safe document, image, audio or video file.',
      );
    }
    if (file.size === 0) {
      throw new Error('The selected file is empty.');
    }
    if (file.size > MAX_MEDIA_BYTES) {
      throw new Error(
        `Attachments must be ${formatBytes(MAX_MEDIA_BYTES)} or smaller.`,
      );
    }

    const mime = resolveMimeType(file, type);
    const encrypted = await this.encryption.encryptMedia(await file.arrayBuffer());
    const response = await firstValueFrom(
      this.api.postBinary<MediaUploadResponse>('/media', encrypted.cipherText, {
        headers: { 'Content-Type': 'application/octet-stream' },
        params: { type },
      }),
    );

    if (!response?.id) {
      throw new Error('Attachment upload failed.');
    }

    return {
      id: response.id,
      type: response.type ?? type,
      mime,
      name: file.name || `Untitled ${type}`,
      size: file.size,
      key: encrypted.key,
      iv: encrypted.iv,
    };
  }

  /** Download the ciphertext and decrypt it for a Blob. */
  async downloadAndDecrypt(metadata: MediaMetadata): Promise<Blob> {
    const encrypted = await firstValueFrom(
      this.api.getBinary(`/media/${encodeURIComponent(metadata.id)}`),
    );
    const plain = await this.encryption.decryptMedia(
      encrypted,
      metadata.key,
      metadata.iv,
    );
    return new Blob([plain], {
      type: metadata.mime || 'application/octet-stream',
    });
  }
}

/**
 * Determine whether a file is an accepted, safe chat attachment. Images,
 * audio and video keep their dedicated types; documents, text, archives and
 * other safe binary formats use the generic `file` type.
 */
export function resolveMediaType(file: File): MediaType | null {
  const extension = extensionOf(file.name);
  if (extension) {
    const mapped = EXTENSION_MIME[extension];
    return mapped ? attachmentTypeForMime(mapped) : null;
  }
  return attachmentTypeForMime(normalizeMime(file.type));
}

/** Best-effort MIME type for a file (used for the encrypted metadata / Blob). */
export function resolveMimeType(file: File, type: MediaType): string {
  const extension = extensionOf(file.name);
  const mapped = extension ? EXTENSION_MIME[extension] : '';
  if (mapped) {
    return mapped;
  }
  const raw = normalizeMime(file.type);
  if (type === 'file' && SAFE_MIME_TYPES.has(raw)) {
    return raw;
  }
  if (raw.startsWith(`${type}/`)) {
    return raw;
  }
  return 'application/octet-stream';
}

/** Human-readable file size. */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 B';
  }
  const units = ['B', 'KB', 'MB', 'GB'];
  const exponent = Math.min(
    Math.floor(Math.log(bytes) / Math.log(1024)),
    units.length - 1,
  );
  const value = bytes / 1024 ** exponent;
  return `${value.toFixed(exponent === 0 ? 0 : 1)} ${units[exponent]}`;
}

function attachmentTypeForMime(mime: string): MediaType | null {
  if (mime.startsWith('image/')) {
    return 'image';
  }
  if (mime.startsWith('video/')) {
    return 'video';
  }
  if (mime.startsWith('audio/')) {
    return 'audio';
  }
  return SAFE_MIME_TYPES.has(mime) ? 'file' : null;
}

function normalizeMime(mime: string): string {
  return mime.split(';', 1)[0].trim().toLowerCase();
}

function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot >= 0 ? name.slice(dot + 1).toLowerCase() : '';
}

/** Allowed extensions exposed for docs/tests. */
export const ALLOWED_ATTACHMENT_EXTENSIONS = Object.freeze(
  Object.keys(EXTENSION_MIME),
);
