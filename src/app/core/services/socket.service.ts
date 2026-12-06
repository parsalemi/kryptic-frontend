import { Injectable, inject } from '@angular/core';
import { Observable, Subject } from 'rxjs';
import { io, Socket } from 'socket.io-client';
import { ENVIRONMENT } from '../config/env.token';
import { Message } from '../models/message';
import { conversationIdFor } from '../models/conversation';

export interface MessageEvent {
  message: Message;
  conversationId: string;
}

export interface TypingEvent {
  conversationId: string;
  senderId: string;
}

/**
 * Socket.io client wrapper.
 *
 * Connects to the backend through the same-origin /socket.io proxy (nginx in
 * Docker, proxy.conf.json in dev). Authentication is passed via the Socket.io
 * `auth` option (Bearer access token), which the backend verifies on every
 * connection.
 *
 * Events are exposed as Observables so UI components react declaratively.
 */
@Injectable({ providedIn: 'root' })
export class SocketService {
  private readonly env = inject(ENVIRONMENT);
  private socket: Socket | null = null;

  private readonly connected$ = new Subject<boolean>();
  private readonly messageReceived$ = new Subject<MessageEvent>();
  private readonly newMessage$ = new Subject<MessageEvent>();
  private readonly typingStart$ = new Subject<TypingEvent>();
  private readonly typingStop$ = new Subject<TypingEvent>();

  /** Connect with a Bearer access token. Idempotent. */
  connect(accessToken: string): void {
    if (this.socket?.connected) {
      return;
    }
    this.socket = io(this.env.socketPath, {
      auth: { token: accessToken },
      transports: ['websocket', 'polling'],
    });

    this.socket.on('connect', () => this.connected$.next(true));
    this.socket.on('disconnect', () => this.connected$.next(false));

    this.socket.on('message_received', (payload: any) =>
      this.messageReceived$.next(this.toMessageEvent(payload)),
    );
    this.socket.on('new_message', (payload: any) =>
      this.newMessage$.next(this.toMessageEvent(payload)),
    );
    this.socket.on('typing_start', (data: TypingEvent) =>
      this.typingStart$.next(data),
    );
    this.socket.on('typing_stop', (data: TypingEvent) =>
      this.typingStop$.next(data),
    );
  }

  disconnect(): void {
    this.socket?.disconnect();
    this.socket = null;
    this.connected$.next(false);
  }

  get connected(): Observable<boolean> {
    return this.connected$.asObservable();
  }

  get messageReceived(): Observable<MessageEvent> {
    return this.messageReceived$.asObservable();
  }

  get newMessage(): Observable<MessageEvent> {
    return this.newMessage$.asObservable();
  }

  get typingStart(): Observable<TypingEvent> {
    return this.typingStart$.asObservable();
  }

  get typingStop(): Observable<TypingEvent> {
    return this.typingStop$.asObservable();
  }

  /** Join the conversation room with another user. */
  joinConversation(otherUserId: string, currentUserId: string): void {
    this.socket?.emit('join_conversation', otherUserId);
  }

  /**
   * Send an already-encrypted message through Socket.io.
   * The backend expects { receiverId, content, sessionKey, iv, authTag }.
   */
  sendMessage(
    payload: {
      receiverId: string;
      content: string;
      sessionKey: string;
      iv: string;
      authTag: string;
    },
    callback?: (result: { ok: boolean; messageId?: string; error?: string }) => void,
  ): void {
    this.socket?.emit('send_message', payload, callback);
  }

  markRead(messageId: string, callback?: (result: { ok: boolean }) => void): void {
    this.socket?.emit('mark_read', { messageId }, callback);
  }

  emitTypingStart(conversationId: string, receiverId: string): void {
    this.socket?.emit('typing_start', { conversationId, receiverId });
  }

  emitTypingStop(conversationId: string, receiverId: string): void {
    this.socket?.emit('typing_stop', { conversationId, receiverId });
  }

  private toMessageEvent(payload: any): MessageEvent {
    const message: Message = {
      id: payload.message?.id ?? payload.id,
      conversationId: payload.conversationId ?? '',
      senderId: payload.message?.sender_id ?? payload.senderId,
      receiverId: payload.message?.receiver_id ?? payload.receiverId,
      content: payload.message?.content ?? payload.content,
      encrypted: true,
      sessionKey: payload.message?.session_key ?? payload.sessionKey,
      iv: payload.message?.iv ?? payload.iv,
      authTag: payload.message?.auth_tag ?? payload.authTag,
      isRead: payload.message?.is_read ?? false,
      createdAt: payload.message?.created_at ?? payload.createdAt,
      updatedAt: payload.message?.updated_at ?? payload.updatedAt,
    } as Message;
    return { message, conversationId: message.conversationId };
  }
}
