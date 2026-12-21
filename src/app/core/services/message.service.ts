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

@Injectable({ providedIn: 'root' })
export class MessageService {
  private readonly api = inject(ApiService);
  private readonly socket = inject(SocketService);

  async getBetween(otherUserId: string, limit = 50, offset = 0): Promise<MessageDto[]> {
    const response = await firstValueFrom(
      this.api.get<MessagesResponse>(`/messages/${otherUserId}`, {
        params: { limit: String(limit), offset: String(offset) },
      }),
    );
    return response?.messages ?? [];
  }

  async getConversations(): Promise<MessageDto[]> {
    const response = await firstValueFrom(
      this.api.get<MessagesResponse>('/messages/conversations'),
    );
    return response?.messages ?? [];
  }

  async getUnread(): Promise<MessageDto[]> {
    const response = await firstValueFrom(
      this.api.get<MessagesResponse>('/messages/unread'),
    );
    return response?.messages ?? [];
  }

  async markRead(messageId: string): Promise<void> {
    await firstValueFrom(this.api.post(`/messages/${messageId}/read`, null));
  }

  async delete(messageId: string): Promise<void> {
    await firstValueFrom(this.api.delete(`/messages/${messageId}`));
  }

  async getPendingResendRequests(): Promise<ResendRequestDto[]> {
    const response = await firstValueFrom(
      this.api.get<ResendRequestsResponse>('/messages/resend-requests'),
    );
    return response?.requests ?? [];
  }

  async getRequestedResendRequests(): Promise<ResendRequestDto[]> {
    const response = await firstValueFrom(
      this.api.get<ResendRequestsResponse>('/messages/resend-requests/requested'),
    );
    return response?.requests ?? [];
  }

  async createResendRequest(messageId: string): Promise<ResendRequestDto> {
    const response = await firstValueFrom(
      this.api.post<ResendRequestResponse>(`/messages/${messageId}/resend-request`, null),
    );
    if (!response?.request) {
      throw new Error('The resend request was not saved.');
    }
    return response.request;
  }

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

  joinConversation(otherUserId: string): void {
    this.socket.joinConversation(otherUserId);
  }

  markReadSocket(messageId: string): void {
    this.socket.markRead(messageId);
  }
}
