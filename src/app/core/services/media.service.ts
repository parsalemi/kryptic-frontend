import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ApiService } from './api.service';
import { EncryptionService } from './encryption.service';
import { MediaMetadata, MediaType } from '../models/message';

/** Must match the backend's MEDIA.MAX_FILE_SIZE_BYTES. */
export const MAX_MEDIA_BYTES = 50 * 1024 * 1024;
export const MEDIA_ACCEPT = 'image/*,video/*,audio/*';

interface MediaUploadResponse {
  id: string;
  type: MediaType;
  size: number;
}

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
};

/**
 * Client-side media pipeline.
 *
 * Encrypts the file locally, uploads only ciphertext, and (on the receiving
 * side) downloads + decrypts the bytes for rendering.
 */
@Injectable({ providedIn: 'root' })
export class MediaService {
  private readonly api = inject(ApiService);
  private readonly encryption = inject(EncryptionService);

  /**
   * Encrypt a file and upload it. The returned metadata goes inside the
   * encrypted message envelope; the media key never reaches the server.
   */
  async encryptAndUpload(file: File): Promise<MediaMetadata> {
    const type = resolveMediaType(file);
    if (!type) {
      throw new Error('Unsupported file type. Choose an image, audio or video file.');
    }
    if (file.size === 0) {
      throw new Error('The selected file is empty.');
    }
    if (file.size > MAX_MEDIA_BYTES) {
      throw new Error(
        `Media files must be ${formatBytes(MAX_MEDIA_BYTES)} or smaller.`,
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
      throw new Error('Media upload failed.');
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

  /** Download the ciphertext and decrypt it for a Blob URL. */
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

/** Determine whether a file is an accepted image, video or audio attachment. */
export function resolveMediaType(file: File): MediaType | null {
  const fromMime = mediaTypeFromMime(file.type);
  if (fromMime) {
    return fromMime;
  }
  const extension = extensionOf(file.name);
  return extension ? mediaTypeFromMime(EXTENSION_MIME[extension] ?? '') : null;
}

/** Best-effort MIME type for a file (used for the decrypted Blob). */
export function resolveMimeType(file: File, type: MediaType): string {
  if (file.type.startsWith(`${type}/`)) {
    return file.type;
  }
  const extension = extensionOf(file.name);
  return (extension && EXTENSION_MIME[extension]) || 'application/octet-stream';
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

function mediaTypeFromMime(mime: string): MediaType | null {
  if (mime.startsWith('image/')) {
    return 'image';
  }
  if (mime.startsWith('video/')) {
    return 'video';
  }
  if (mime.startsWith('audio/')) {
    return 'audio';
  }
  return null;
}

function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot >= 0 ? name.slice(dot + 1).toLowerCase() : '';
}
