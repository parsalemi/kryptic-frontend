import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { Observable } from 'rxjs';
import { ApiService } from './api.service';
import { SocketService } from './socket.service';
import {
  MessageDto,
  PresenceUpdateEvent,
  ResendRequestDto,
  SocketMessageEvent,
  SocketTypingEvent,
} from '../models/message';

interface MessagesResponse {
  messages: MessageDto[];
}

interface ResendRequestsResponse {
  requests: ResendRequestDto[];
}

interface ResendRequestResponse {
  request: ResendRequestDto;
}

/**
 * Message API + real-time delivery.
 *
 * REST for history, conversation summaries, unread and read receipts.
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
  async getBetween(otherUserId: string, limit = 50, offset = 0): Promise<MessageDto[]> {
    const response = await firstValueFrom(
      this.api.get<MessagesResponse>(`/messages/${otherUserId}`, {
        params: { limit: String(limit), offset: String(offset) },
      }),
    );
    return response?.messages ?? [];
  }

  /** Latest message per conversation (GET /messages/conversations). */
  async getConversations(): Promise<MessageDto[]> {
    const response = await firstValueFrom(
      this.api.get<MessagesResponse>('/messages/conversations'),
    );
    return response?.messages ?? [];
  }

  /** Unread messages for the current user (GET /messages/unread). */
  async getUnread(): Promise<MessageDto[]> {
    const response = await firstValueFrom(
      this.api.get<MessagesResponse>('/messages/unread'),
    );
    return response?.messages ?? [];
  }

  /** Mark a message as read (POST /messages/:messageId/read). */
  async markRead(messageId: string): Promise<void> {
    await firstValueFrom(this.api.post(`/messages/${messageId}/read`, null));
  }

  /** Permanently delete a message (DELETE /messages/:messageId). */
  async delete(messageId: string): Promise<void> {
    await firstValueFrom(this.api.delete(`/messages/${messageId}`));
  }

  /** Pending requests waiting for the current user to resend (GET /messages/resend-requests). */
  async getPendingResendRequests(): Promise<ResendRequestDto[]> {
    const response = await firstValueFrom(
      this.api.get<ResendRequestsResponse>('/messages/resend-requests'),
    );
    return response?.requests ?? [];
  }

  /** Requests this user created for unreadable incoming messages. */
  async getRequestedResendRequests(): Promise<ResendRequestDto[]> {
    const response = await firstValueFrom(
      this.api.get<ResendRequestsResponse>('/messages/resend-requests/requested'),
    );
    return response?.requests ?? [];
  }

  /** Ask the sender to re-encrypt one unreadable incoming message. */
  async createResendRequest(messageId: string): Promise<ResendRequestDto> {
    const response = await firstValueFrom(
      this.api.post<ResendRequestResponse>(`/messages/${messageId}/resend-request`, null),
    );
    if (!response?.request) {
      throw new Error('The resend request was not saved.');
    }
    return response.request;
  }

  /** Sender declines a pending resend request. */
  async dismissResendRequest(requestId: string): Promise<ResendRequestDto> {
    const response = await firstValueFrom(
      this.api.post<ResendRequestResponse>(
        `/messages/resend-requests/${requestId}/dismiss`,
        null,
      ),
    );
    if (!response?.request) {
      throw new Error('The resend request was not updated.');
    }
    return response.request;
  }

  /** Expose socket event streams. */
  get messageReceived(): Observable<SocketMessageEvent> {
    return this.socket.messageReceived;
  }

  get resendRequested(): Observable<ResendRequestDto> {
    return this.socket.resendRequested;
  }

  get resendRequestResolved(): Observable<ResendRequestDto> {
    return this.socket.resendRequestResolved;
  }

  get newMessage(): Observable<SocketMessageEvent> {
    return this.socket.newMessage;
  }

  get typingStart(): Observable<SocketTypingEvent> {
    return this.socket.typingStart;
  }

  get typingStop(): Observable<SocketTypingEvent> {
    return this.socket.typingStop;
  }

  get presenceUpdate(): Observable<PresenceUpdateEvent> {
    return this.socket.presenceUpdate;
  }

  /** Join the conversation room with another user. */
  joinConversation(otherUserId: string): void {
    this.socket.joinConversation(otherUserId);
  }

  /** Mark a message as read via Socket.io. */
  markReadSocket(messageId: string): void {
    this.socket.markRead(messageId);
  }
}
