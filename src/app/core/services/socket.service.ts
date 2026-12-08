import { Injectable, inject, signal, WritableSignal } from '@angular/core';
import { Observable, Subject } from 'rxjs';
import { io, Socket } from 'socket.io-client';
import { ENVIRONMENT } from '../config/env.token';

export interface SocketMessageEvent {
  message: any;
  conversationId: string;
}

export interface SocketTypingEvent {
  conversationId: string;
  senderId: string;
}

/**
 * Socket.io client wrapper for real-time encrypted chat.
 *
 * Connects through the same-origin /socket.io proxy (nginx in Docker,
 * proxy.conf.json in dev). Authentication via Socket.io `auth` option
 * (Bearer access token), verified by the backend on every connection.
 *
 * All state is exposed as Angular Signals for reactive rendering.
 */
@Injectable({ providedIn: 'root' })
export class SocketService {
  private readonly env = inject(ENVIRONMENT);
  private socket: Socket | null = null;

  private readonly connected$ = new Subject<boolean>();
  private readonly messageReceived$ = new Subject<SocketMessageEvent>();
  private readonly newMessage$ = new Subject<SocketMessageEvent>();
  private readonly typingStart$ = new Subject<SocketTypingEvent>();
  private readonly typingStop$ = new Subject<SocketTypingEvent>();

  /** Reactive socket connection state. */
  private readonly _isConnected: WritableSignal<boolean> = signal<boolean>(false);
  readonly isConnected = this._isConnected.asReadonly();

  /** Connect with a Bearer access token. Returns a promise that resolves when connected. */
  connect(accessToken: string): Promise<void> {
    // Already connected — resolve immediately
    if (this.socket?.connected) {
      this._isConnected.set(true);
      return Promise.resolve();
    }

    return new Promise((resolve, reject) => {
      this.socket = io(this.env.socketPath, {
        auth: { token: accessToken },
        transports: ['websocket', 'polling'],
        timeout: 10000,
        reconnection: true,
        reconnectionAttempts: 5,
        reconnectionDelay: 1000,
      });

      this.socket.on('connect', () => {
        this._isConnected.set(true);
        this.connected$.next(true);
        resolve();
      });

      this.socket.on('connect_error', (err: any) => {
        console.error('[SocketService] connect_error:', err?.message || err);
        this._isConnected.set(false);
        this.connected$.next(false);
        // Don't reject — let the page still work without real-time features
        resolve();
      });

      this.socket.on('disconnect', () => {
        this._isConnected.set(false);
        this.connected$.next(false);
      });

      this.socket.on('message_received', (payload: any) =>
        this.messageReceived$.next(this.toMessageEvent(payload)),
      );
      this.socket.on('new_message', (payload: any) =>
        this.newMessage$.next(this.toMessageEvent(payload)),
      );
      this.socket.on('typing_start', (data: SocketTypingEvent) =>
        this.typingStart$.next(data),
      );
      this.socket.on('typing_stop', (data: SocketTypingEvent) =>
        this.typingStop$.next(data),
      );
    });
  }

  disconnect(): void {
    this.socket?.disconnect();
    this.socket = null;
    this._isConnected.set(false);
    this.connected$.next(false);
  }

  get connected(): Observable<boolean> {
    return this.connected$.asObservable();
  }

  get messageReceived(): Observable<SocketMessageEvent> {
    return this.messageReceived$.asObservable();
  }

  get newMessage(): Observable<SocketMessageEvent> {
    return this.newMessage$.asObservable();
  }

  get typingStart(): Observable<SocketTypingEvent> {
    return this.typingStart$.asObservable();
  }

  get typingStop(): Observable<SocketTypingEvent> {
    return this.typingStop$.asObservable();
  }

  /** Join the conversation room with another user. */
  joinConversation(otherUserId: string): void {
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

  markRead(
    messageId: string,
    callback?: (result: { ok: boolean }) => void,
  ): void {
    this.socket?.emit('mark_read', { messageId }, callback);
  }

  emitTypingStart(conversationId: string, receiverId: string): void {
    this.socket?.emit('typing_start', { conversationId, receiverId });
  }

  emitTypingStop(conversationId: string, receiverId: string): void {
    this.socket?.emit('typing_stop', { conversationId, receiverId });
  }

  private toMessageEvent(payload: any): SocketMessageEvent {
    return {
      message: payload.message ?? payload,
      conversationId: payload.conversationId ?? '',
    };
  }
}
