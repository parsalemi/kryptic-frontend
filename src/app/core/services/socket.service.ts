import { Injectable, inject, signal, WritableSignal } from '@angular/core';
import { Observable, Subject } from 'rxjs';
import { io, Socket } from 'socket.io-client';
import { ENVIRONMENT } from '../config/env.token';
import {
  MessageReadEvent,
  PresenceUpdateEvent,
  ResendRequestDto,
  ResendRequestEvent,
  SendMessageAck,
  SendMessagePayload,
  SocketMessageEvent,
  SocketTypingEvent,
} from '../models/message';

interface ServerToClientEvents {
  message_received: (payload: SocketMessageEvent) => void;
  new_message: (payload: SocketMessageEvent) => void;
  typing_start: (payload: SocketTypingEvent) => void;
  typing_stop: (payload: SocketTypingEvent) => void;
  presence_update: (payload: PresenceUpdateEvent) => void;
  message_read: (payload: MessageReadEvent) => void;
  resend_requested: (payload: ResendRequestEvent) => void;
  resend_request_resolved: (payload: ResendRequestEvent) => void;
}

interface ClientToServerEvents {
  join_conversation: (otherUserId: string) => void;
  send_message: (
    payload: SendMessagePayload,
    callback: (result: SendMessageAck) => void,
  ) => void;
  mark_read: (
    payload: { messageId: string },
    callback: (result: { ok: boolean; error?: string }) => void,
  ) => void;
  typing_start: (payload: { conversationId: string; receiverId: string }) => void;
  typing_stop: (payload: { conversationId: string; receiverId: string }) => void;
}

type KrypticSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

/**
 * Socket.io client wrapper for real-time encrypted chat.
 *
 * Connection notes — important:
 *   `io(path)` treats its first argument as a NAMESPACE. Passing '/socket.io'
 *   therefore asks the server for namespace "/socket.io" and fails with
 *   "Invalid namespace". The Engine.IO endpoint must be passed as the `path`
 *   option instead, so we connect to the default namespace:
 *
 *       io({ path: '/socket.io', auth: { token } })
 *
 * This keeps the same-origin proxy working (proxy.conf.json in dev, nginx in
 * Docker) without CORS.
 *
 * All reactive state is exposed as Angular Signals.
 */
@Injectable({ providedIn: 'root' })
export class SocketService {
  private readonly env = inject(ENVIRONMENT);
  private socket: KrypticSocket | null = null;
  private connectPromise: Promise<void> | null = null;
  private currentToken = '';

  private readonly messageReceived$ = new Subject<SocketMessageEvent>();
  private readonly newMessage$ = new Subject<SocketMessageEvent>();
  private readonly typingStart$ = new Subject<SocketTypingEvent>();
  private readonly typingStop$ = new Subject<SocketTypingEvent>();
  private readonly presenceUpdate$ = new Subject<PresenceUpdateEvent>();
  private readonly messageRead$ = new Subject<MessageReadEvent>();
  private readonly resendRequested$ = new Subject<ResendRequestDto>();
  private readonly resendRequestResolved$ = new Subject<ResendRequestDto>();

  /** Reactive socket connection state. */
  private readonly _connected: WritableSignal<boolean> = signal<boolean>(false);
  readonly connected = this._connected.asReadonly();

  /** Last connection error, if any. Cleared on a successful connection. */
  private readonly _connectionError: WritableSignal<string> = signal<string>('');
  readonly connectionError = this._connectionError.asReadonly();

  /**
   * Connect (or reuse an existing connection) and resolve once the handshake
   * completes. Never rejects: a failed connection is reported through the
   * `connectionError` signal so the UI can still render history and retry.
   */
  connect(accessToken: string): Promise<void> {
    if (this.socket?.connected && this.currentToken === accessToken) {
      this._connected.set(true);
      return Promise.resolve();
    }

    if (this.connectPromise) {
      return this.connectPromise;
    }

    this.currentToken = accessToken;
    this._connectionError.set('');

    this.connectPromise = new Promise<void>((resolve) => {
      // Tear down any stale socket before creating a new one.
      this.socket?.removeAllListeners();
      this.socket?.disconnect();

      const socket = io({
        path: this.env.socketPath,
        auth: { token: accessToken },
        transports: ['websocket', 'polling'],
        timeout: 10000,
        reconnection: true,
        reconnectionAttempts: 10,
        reconnectionDelay: 1000,
      }) as KrypticSocket;

      this.socket = socket;

      const settle = (): void => {
        this.connectPromise = null;
        resolve();
      };

      socket.on('connect', () => {
        this._connected.set(true);
        this._connectionError.set('');
        settle();
      });

      socket.on('connect_error', (error: Error) => {
        this._connected.set(false);
        this._connectionError.set(error?.message || 'Unable to connect to chat');
        // Resolve so pages can still load; sends will surface a clear error.
        settle();
      });

      socket.on('disconnect', () => {
        this._connected.set(false);
      });

      socket.on('message_received', (payload) => this.messageReceived$.next(payload));
      socket.on('new_message', (payload) => this.newMessage$.next(payload));
      socket.on('typing_start', (payload) => this.typingStart$.next(payload));
      socket.on('typing_stop', (payload) => this.typingStop$.next(payload));
      socket.on('presence_update', (payload) => this.presenceUpdate$.next(payload));
      socket.on('message_read', (payload) => this.messageRead$.next(payload));
      socket.on('resend_requested', (payload) => this.resendRequested$.next(payload.request));
      socket.on('resend_request_resolved', (payload) =>
        this.resendRequestResolved$.next(payload.request),
      );
    });

    return this.connectPromise;
  }

  /** True when the transport is connected. */
  isConnected(): boolean {
    return this.socket?.connected === true;
  }

  disconnect(): void {
    this.socket?.removeAllListeners();
    this.socket?.disconnect();
    this.socket = null;
    this.connectPromise = null;
    this.currentToken = '';
    this._connected.set(false);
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

  get presenceUpdate(): Observable<PresenceUpdateEvent> {
    return this.presenceUpdate$.asObservable();
  }

  get messageRead(): Observable<MessageReadEvent> {
    return this.messageRead$.asObservable();
  }

  /** A recipient asked this user to resend one of their messages. */
  get resendRequested(): Observable<ResendRequestDto> {
    return this.resendRequested$.asObservable();
  }

  /** A resend request was fulfilled or dismissed. */
  get resendRequestResolved(): Observable<ResendRequestDto> {
    return this.resendRequestResolved$.asObservable();
  }

  /** Join the conversation room with another user. */
  joinConversation(otherUserId: string): void {
    this.socket?.emit('join_conversation', otherUserId);
  }

  /**
   * Send an already-encrypted message through Socket.io.
   * The callback always fires (immediately with an error if disconnected),
   * so callers can never hang on a missing acknowledgement.
   */
  sendMessage(
    payload: SendMessagePayload,
    callback: (result: SendMessageAck) => void,
  ): void {
    if (!this.socket?.connected) {
      callback({ ok: false, error: 'Socket not connected. Please try again.' });
      return;
    }
    this.socket.emit('send_message', payload, callback);
  }

  markRead(
    messageId: string,
    callback?: (result: { ok: boolean; error?: string }) => void,
  ): void {
    if (!this.socket?.connected) {
      callback?.({ ok: false, error: 'Socket not connected' });
      return;
    }
    this.socket.emit('mark_read', { messageId }, (result) => callback?.(result));
  }

  emitTypingStart(conversationId: string, receiverId: string): void {
    this.socket?.emit('typing_start', { conversationId, receiverId });
  }

  emitTypingStop(conversationId: string, receiverId: string): void {
    this.socket?.emit('typing_stop', { conversationId, receiverId });
  }
}
