import { Injectable, inject } from '@angular/core';
import { AuthService } from './auth.service';
import { EncryptionService } from './encryption.service';
import { SocketService } from './socket.service';
import { UserService } from './user.service';
import {
  decodeMessage,
  DecodedMessage,
  mediaPreviewText,
  MessageDto,
  ResendRequestDto,
  SendMessageAck,
  SendMessagePayload,
} from '../models/message';

/** Thrown when the sender's own copy of a requested message cannot be recovered. */
export class ResendSourceError extends Error {
  constructor() {
    super('This message can no longer be recovered from this browser.');
    this.name = 'ResendSourceError';
  }
}

export interface ResentMessageResult {
  messageId: string;
  decoded: DecodedMessage;
  createdAt: string;
}

/**
 * Client-side helpers for the resend-request flow.
 *
 * A sender can only resend a message if they can decrypt their own copy
 * (`sender_key` + their current private key). The decrypted plaintext (which
 * may be a media envelope) is then re-encrypted for the recipient's current
 * public key and sent as a new message tagged with `resentFromMessageId`, so
 * the recipient keeps the old unreadable bubble and gets a fresh readable one.
 */
@Injectable({ providedIn: 'root' })
export class ResendService {
  private readonly auth = inject(AuthService);
  private readonly encryption = inject(EncryptionService);
  private readonly socket = inject(SocketService);
  private readonly userService = inject(UserService);

  /**
   * Decrypt the sender's own copy of a sent message using the copy of the
   * session key wrapped with their public key (`sender_key`).
   * Returns null when no key is available or decryption fails.
   */
  async decryptOwnCopy(message: MessageDto, privateKeyPem: string): Promise<string | null> {
    if (!privateKeyPem || !message.sender_key) {
      return null;
    }
    try {
      return await this.encryption.decryptMessage(
        message.content,
        message.iv,
        message.auth_tag,
        message.sender_key,
        privateKeyPem,
      );
    } catch {
      return null;
    }
  }

  /**
   * Short preview of a message the sender is asked to resend, or null when
   * their browser cannot decrypt its own copy.
   */
  async previewOwnCopy(
    message: MessageDto | undefined,
    privateKeyPem: string,
  ): Promise<string | null> {
    if (!message) {
      return null;
    }
    const plain = await this.decryptOwnCopy(message, privateKeyPem);
    if (plain === null) {
      return null;
    }
    const decoded = decodeMessage(plain);
    return mediaPreviewText(decoded.text, decoded.media?.type);
  }

  /**
   * Decrypt the original message, re-encrypt it for the recipient's current
   * public key (fetched fresh from the backend) and send it as a new message.
   */
  async resend(
    request: ResendRequestDto,
    privateKeyPem: string,
    ownPublicKeyPem: string,
  ): Promise<ResentMessageResult> {
    const source = request.message;
    if (!source || source.is_deleted) {
      throw new ResendSourceError();
    }

    const plaintext = await this.decryptOwnCopy(source, privateKeyPem);
    if (plaintext === null) {
      throw new ResendSourceError();
    }

    let recipientPublicKey: string;
    try {
      recipientPublicKey = await this.userService.getPublicKey(request.requester_id);
    } catch {
      throw new Error(
        'Could not fetch the recipient’s current public key. They may need to open the app once so a key is published.',
      );
    }
    if (!recipientPublicKey) {
      throw new Error('The recipient has no public key yet.');
    }

    const encrypted = await this.encryption.encryptMessage(
      plaintext,
      recipientPublicKey,
      ownPublicKeyPem || undefined,
    );
    const decoded = decodeMessage(plaintext);
    const media = decoded.media;

    if (!this.socket.isConnected()) {
      await this.socket.connect(this.auth.accessToken);
    }
    if (!this.socket.isConnected()) {
      throw new Error(
        this.socket.connectionError() ||
          'Chat connection is unavailable. Please refresh and try again.',
      );
    }

    const payload: SendMessagePayload = {
      receiverId: request.requester_id,
      content: encrypted.content,
      sessionKey: encrypted.sessionKey,
      ...(encrypted.senderKey !== undefined && { senderKey: encrypted.senderKey }),
      resentFromMessageId: source.id,
      iv: encrypted.iv,
      authTag: encrypted.authTag,
      ...(media !== undefined && { mediaId: media.id, mediaType: media.type }),
    };

    const messageId = await this.sendOverSocket(payload);
    return { messageId, decoded, createdAt: new Date().toISOString() };
  }

  private sendOverSocket(payload: SendMessagePayload): Promise<string> {
    return new Promise<string>((resolve, reject) => {
      const timeoutId = setTimeout(() => {
        reject(new Error('Resend timed out. Please try again.'));
      }, 15000);

      const callback = (result: SendMessageAck): void => {
        clearTimeout(timeoutId);
        if (result.ok) {
          resolve(result.messageId ?? `local-${Date.now()}`);
        } else {
          reject(new Error(result.error || 'Failed to resend the message.'));
        }
      };

      try {
        this.socket.sendMessage(payload, callback);
      } catch (err: unknown) {
        clearTimeout(timeoutId);
        reject(err);
      }
    });
  }
}
