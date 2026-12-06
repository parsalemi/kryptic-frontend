import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ApiService } from './api.service';
import { SocketService, MessageEvent } from './socket.service';
import { SendMessageDto } from '../models/message';
import { mapMessageDto } from '../models/message';
import { ApiResponse } from '../models/api-response';

/**
 * Message API + real-time delivery.
 * - REST for history/unread/read/delete.
 * - Socket.io for sending and receiving messages in real time.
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
    return extractData(response).messages ?? [];
  }

  /** Unread messages for the current user (GET /messages/unread). */
  async getUnread(): Promise<any[]> {
    const response = await firstValueFrom(this.api.get<any>('/messages/unread'));
    return extractData(response).messages ?? [];
  }

  /** Mark a message as read (POST /messages/:messageId/read). */
  async markRead(messageId: string): Promise<void> {
    await firstValueFrom(this.api.post(`/messages/${messageId}/read`, null));
  }

  /** Soft-delete a message (DELETE /messages/:messageId). */
  async delete(messageId: string): Promise<void> {
    await firstValueFrom(this.api.delete(`/messages/${messageId}`));
  }

  /** Map wire DTOs to domain messages. */
  mapDtos(dtos: any[], currentUserId: string): any[] {
    return dtos.map((dto) => mapMessageDto(dto, currentUserId));
  }

  /** Expose socket event streams. */
  get messageReceived() {
    return this.socket.messageReceived;
  }

  get newMessage() {
    return this.socket.newMessage;
  }
}

function extractData(response: ApiResponse): any {
  if (!response.success) {
    throw new Error(response.error || response.message || 'Request failed');
  }
  return response.data;
}
