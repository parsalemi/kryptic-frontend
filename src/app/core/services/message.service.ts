import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ApiService } from './api.service';
import { SocketService } from './socket.service';
import { SendMessageDto } from '../models/message';

/**
 * Message API + real-time delivery.
 *
 * REST for history/unread/read/delete.
 * Socket.io for sending and receiving messages in real time.
 *
 * Backend message wire format (snake_case):
 *   { id, sender_id, receiver_id, content, session_key, iv, auth_tag,
 *     media_id, media_type, media_path, media_enc_key,
 *     is_read, read_at, is_delivered, delivered_at, created_at, updated_at }
 */
@Injectable({ providedIn: 'root' })
export class MessageService {
  private readonly api = inject(ApiService);
  private readonly socket = inject(SocketService);

  /** Messages between the current user and another user (GET /messages/:userId). */
  async getBetween(otherUserId: string, limit = 50, offset = 0): Promise<any[]> {
    const response = await firstValueFrom(
      this.api.get<any>(`/messages/${otherUserId}`, {
        params: { limit: String(limit), offset: String(offset) },
      }),
    );
    return response?.messages ?? response ?? [];
  }

  /** Unread messages for the current user (GET /messages/unread). */
  async getUnread(): Promise<any[]> {
    const response = await firstValueFrom(this.api.get<any>('/messages/unread'));
    return response?.messages ?? response ?? [];
  }

  /** Mark a message as read (POST /messages/:messageId/read). */
  async markRead(messageId: string): Promise<void> {
    await firstValueFrom(this.api.post(`/messages/${messageId}/read`, null));
  }

  /** Soft-delete a message (DELETE /messages/:messageId). */
  async delete(messageId: string): Promise<void> {
    await firstValueFrom(this.api.delete(`/messages/${messageId}`));
  }

  /** Map wire DTOs (snake_case) to domain messages (camelCase). */
  mapDtos(dtos: any[], currentUserId: string): any[] {
    return dtos.map((dto) => this.mapDto(dto, currentUserId));
  }

  private mapDto(dto: any, currentUserId: string): any {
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
    };
  }

  /** Expose socket event streams. */
  get messageReceived() {
    return this.socket.messageReceived;
  }

  get newMessage() {
    return this.socket.newMessage;
  }

  /** Join the conversation room with another user. */
  joinConversation(otherUserId: string): void {
    this.socket.joinConversation(otherUserId);
  }

  /** Mark a message as read via Socket.io. */
  markReadSocket(messageId: string): void {
    this.socket.markRead(messageId);
  }

  /** Emit typing start/stop via Socket.io. */
  typingStart(conversationId: string, receiverId: string): void {
    this.socket.emitTypingStart(conversationId, receiverId);
  }

  typingStop(conversationId: string, receiverId: string): void {
    this.socket.emitTypingStop(conversationId, receiverId);
  }
}
