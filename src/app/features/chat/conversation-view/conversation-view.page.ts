import {
  Component,
  inject,
  OnDestroy,
  OnInit,
  signal,
  WritableSignal,
} from '@angular/core';
import { ActivatedRoute, NavigationEnd, Router, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { filter, Subscription } from 'rxjs';
import { AuthService } from '../../../core/services/auth.service';
import { EncryptionService } from '../../../core/services/encryption.service';
import { MessageService } from '../../../core/services/message.service';
import { SocketService } from '../../../core/services/socket.service';
import { UserService } from '../../../core/services/user.service';
import {
  ChatMessage,
  conversationIdFor,
  MessageDto,
  SendMessageAck,
  SocketMessageEvent,
} from '../../../core/models/message';
import { PublicUser } from '../../../core/models/user';
import { loadKeyPair } from '../../../core/storage/indexed-db';

/**
 * Conversation view page.
 * End-to-end encrypted real-time chat with one other user.
 *
 * Flow:
 *   1. Connect the socket (awaited, so sends never race the handshake).
 *   2. Load our profile + RSA private key from IndexedDB (keyed by user id).
 *   3. Load the recipient's profile and public key.
 *   4. Load and decrypt history.
 *   5. Subscribe to incoming messages + typing + presence.
 *
 * All state is exposed as Angular Signals for reactive rendering.
 */
@Component({
  selector: 'app-conversation-view',
  standalone: true,
  imports: [FormsModule, RouterLink],
  templateUrl: './conversation-view.html',
  styleUrl: './conversation-view.scss',
})
export class ConversationViewPage implements OnInit, OnDestroy {
  private readonly route = inject(ActivatedRoute);
  private readonly auth = inject(AuthService);
  private readonly userService = inject(UserService);
  private readonly messageService = inject(MessageService);
  private readonly socket = inject(SocketService);
  private readonly encryption = inject(EncryptionService);
  private readonly router = inject(Router);

  private conversationId = '';
  private initToken = 0;
  private ownPublicKeyPem = '';
  /** Shared in-flight reload of the local key pair, if any. */
  private ownKeyRefresh: Promise<boolean> | null = null;
  /** Message ids currently being decrypted, preventing duplicate appends. */
  private readonly incomingInFlight = new Set<string>();
  private readonly subscriptions = new Subscription();
  private socketSubscriptions = new Subscription();
  private typingTimer: ReturnType<typeof setTimeout> | null = null;
  private typingCooldown: ReturnType<typeof setTimeout> | null = null;

  /** The other user's id (from the route). */
  protected readonly otherUserId = signal<string>('');
  /** The current user's id. */
  protected readonly currentUserId = signal<string>('');
  /** The other user's public profile. */
  protected readonly otherUser: WritableSignal<PublicUser | null> = signal<PublicUser | null>(null);
  /** The other user's RSA public key PEM. */
  protected readonly recipientPublicKeyPem = signal<string>('');
  /** Our RSA private key PEM (from IndexedDB). */
  protected readonly privateKeyPem = signal<string>('');
  /** Messages rendered in the thread. */
  protected readonly messages: WritableSignal<ChatMessage[]> = signal<ChatMessage[]>([]);
  /** Whether the initial load is in flight. */
  protected readonly loading: WritableSignal<boolean> = signal<boolean>(true);
  /** The draft message text. */
  protected readonly draft = signal<string>('');
  /** Whether a message is being sent. */
  protected readonly sending: WritableSignal<boolean> = signal<boolean>(false);
  /** Whether the other user is typing. */
  protected readonly remoteTyping: WritableSignal<boolean> = signal<boolean>(false);
  /** Last error message. */
  protected readonly error: WritableSignal<string> = signal<string>('');
  /** Live socket connection state. */
  protected readonly connected = this.socket.connected;
  /** Last socket connection error. */
  protected readonly connectionError = this.socket.connectionError;

  async ngOnInit(): Promise<void> {
    // Refresh whenever this route is (re)activated. Angular may reuse the
    // component instance when only the `:userId` param changes.
    this.subscriptions.add(
      this.router.events
        .pipe(filter((event): event is NavigationEnd => event instanceof NavigationEnd))
        .subscribe((event) => {
          const userId = this.route.snapshot.paramMap.get('userId');
          if (userId && event.urlAfterRedirects.startsWith(`/conversations/${userId}`)) {
            void this.initConversation(userId);
          }
        }),
    );

    const userId = this.route.snapshot.paramMap.get('userId');
    if (userId) {
      await this.initConversation(userId);
    } else {
      this.error.set('No conversation selected.');
      this.loading.set(false);
    }
  }

  private async initConversation(userId: string): Promise<void> {
    const token = ++this.initToken;
    this.otherUserId.set(userId);
    this.loading.set(true);
    this.error.set('');
    this.messages.set([]);

    // Start the socket handshake immediately; it is awaited below.
    const connectPromise = this.socket.connect(this.auth.accessToken);

    try {
      const me = await this.userService.me();
      if (!me) {
        throw new Error('Could not load your profile. Please log in again.');
      }
      if (token !== this.initToken) {
        return;
      }
      this.currentUserId.set(me.id);
      this.ownPublicKeyPem = me.publicKey;

      const keyPair = await loadKeyPair(me.id, me.publicKey || undefined);
      this.privateKeyPem.set(keyPair?.privateKeyPem ?? '');

      await connectPromise;
      if (token !== this.initToken) {
        return;
      }

      this.conversationId = conversationIdFor(me.id, userId);
      this.socket.joinConversation(userId);

      const [fetchedPublicKey, otherProfile] = await Promise.all([
        this.userService.getPublicKey(userId).catch(() => ''),
        this.userService.getById(userId).catch(() => null),
      ]);
      if (token !== this.initToken) {
        return;
      }

      this.otherUser.set(otherProfile);
      this.recipientPublicKeyPem.set(
        fetchedPublicKey || otherProfile?.publicKey || '',
      );

      await this.loadHistory();
      if (token !== this.initToken) {
        return;
      }
      this.setupSocketListeners();
      await this.markHistoryRead();

      this.loading.set(false);
    } catch (err: unknown) {
      if (token !== this.initToken) {
        return;
      }
      this.error.set(this.messageOf(err, 'Failed to load conversation.'));
      this.loading.set(false);
    }
  }

  private setupSocketListeners(): void {
    // Route reuse can call initConversation again; replace old listeners.
    this.socketSubscriptions.unsubscribe();
    this.socketSubscriptions = new Subscription();

    this.socketSubscriptions.add(
      this.socket.messageReceived.subscribe((event) => this.handleIncoming(event)),
    );
    this.socketSubscriptions.add(
      this.socket.newMessage.subscribe((event) => this.handleIncoming(event)),
    );
    this.socketSubscriptions.add(
      this.socket.typingStart.subscribe((event) => {
        if (
          event.conversationId === this.conversationId &&
          event.senderId === this.otherUserId()
        ) {
          this.remoteTyping.set(true);
        }
      }),
    );
    this.socketSubscriptions.add(
      this.socket.typingStop.subscribe((event) => {
        if (
          event.conversationId === this.conversationId &&
          event.senderId === this.otherUserId()
        ) {
          this.remoteTyping.set(false);
        }
      }),
    );
    this.socketSubscriptions.add(
      this.socket.presenceUpdate.subscribe((event) => {
        const user = this.otherUser();
        if (user && event.userId === user.id) {
          this.otherUser.set({ ...user, status: event.status });
        }
      }),
    );
    this.socketSubscriptions.add(
      this.socket.messageRead.subscribe((event) => {
        if (event.readerId !== this.otherUserId()) {
          return;
        }
        this.messages.update((messages) =>
          messages.map((message) =>
            message.id === event.messageId ? { ...message, isRead: true } : message,
          ),
        );
      }),
    );
  }

  private handleIncoming(event: SocketMessageEvent): void {
    if (event.message.sender_id === this.currentUserId()) {
      return;
    }
    if (event.message.receiver_id !== this.currentUserId()) {
      return;
    }
    void this.addIncoming(event.message);
  }

  private async loadHistory(): Promise<void> {
    const dtos = await this.messageService.getBetween(this.otherUserId(), 50, 0);
    const decrypted = await Promise.all(
      dtos.map(async (dto): Promise<ChatMessage> => ({
        id: dto.id,
        senderId: dto.sender_id,
        text: await this.decryptDto(dto),
        createdAt: dto.created_at,
        isMine: dto.sender_id === this.currentUserId(),
        isRead: dto.is_read,
      })),
    );
    decrypted.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    this.messages.set(this.dedupe(decrypted));
    this.scrollToBottom();
  }

  private async decryptDto(dto: MessageDto, allowKeyRefresh = false): Promise<string> {
    const isMine = dto.sender_id === this.currentUserId();
    // Our own messages carry a copy of the session key wrapped with our public
    // key; incoming messages use the copy wrapped for the recipient (us).
    const wrappedSessionKey = isMine ? dto.sender_key : dto.session_key;
    if (!wrappedSessionKey) {
      return '[unable to decrypt]';
    }

    const decrypted = await this.tryDecrypt(dto, wrappedSessionKey);
    if (decrypted !== null) {
      return decrypted;
    }

    // A live message may have been encrypted for a key pair that replaced ours
    // in another tab. History loads skip this: old messages are expected to be
    // unreadable after a key change.
    if (allowKeyRefresh && (await this.refreshOwnKeyPair())) {
      const retried = await this.tryDecrypt(dto, wrappedSessionKey);
      if (retried !== null) {
        return retried;
      }
    }
    return '[unable to decrypt]';
  }

  private async tryDecrypt(
    dto: MessageDto,
    wrappedSessionKey: string,
  ): Promise<string | null> {
    const privateKeyPem = this.privateKeyPem();
    if (!privateKeyPem) {
      return null;
    }
    try {
      return await this.encryption.decryptMessage(
        dto.content,
        dto.iv,
        dto.auth_tag,
        wrappedSessionKey,
        privateKeyPem,
      );
    } catch {
      return null;
    }
  }

  /**
   * Reload our key pair from IndexedDB after a decrypt failure.
   *
   * Concurrent failures share one request so a burst of messages cannot cause
   * duplicate profile calls.
   *
   * @returns true when a usable private key is now loaded.
   */
  private async refreshOwnKeyPair(): Promise<boolean> {
    if (!this.ownKeyRefresh) {
      this.ownKeyRefresh = this.loadOwnKeyPair().finally(() => {
        this.ownKeyRefresh = null;
      });
    }
    return this.ownKeyRefresh;
  }

  private async loadOwnKeyPair(): Promise<boolean> {
    try {
      const me = await this.userService.me();
      if (!me?.publicKey) {
        return false;
      }
      const keyPair = await loadKeyPair(me.id, me.publicKey);
      if (!keyPair) {
        return false;
      }
      this.privateKeyPem.set(keyPair.privateKeyPem);
      this.ownPublicKeyPem = me.publicKey;
      return true;
    } catch {
      return false;
    }
  }

  private async markHistoryRead(): Promise<void> {
    const unread = this.messages().filter((message) => !message.isMine && !message.isRead);
    for (const message of unread) {
      try {
        await this.messageService.markRead(message.id);
        this.messageService.markReadSocket(message.id);
        this.messages.update((messages) =>
          messages.map((m) => (m.id === message.id ? { ...m, isRead: true } : m)),
        );
      } catch {
        /* best-effort */
      }
    }
  }

  async send(): Promise<void> {
    const text = this.draft().trim();
    if (!text || this.sending()) {
      return;
    }

    this.sending.set(true);
    this.draft.set('');
    this.error.set('');

    try {
      // The recipient may have generated a new key pair since this
      // conversation was opened. Always encrypt with the key the backend
      // currently holds, otherwise the recipient cannot decrypt the message.
      const publicKey = await this.resolveRecipientPublicKey();
      if (!publicKey) {
        throw new Error(
          'Cannot send: this user has no public key. They must log in once so their key is registered.',
        );
      }

      const payload = await this.encryption.encryptMessage(
        text,
        publicKey,
        this.ownPublicKeyPem || undefined,
      );

      // Retry the connection once if the socket dropped or never came up.
      if (!this.socket.isConnected()) {
        await this.socket.connect(this.auth.accessToken);
      }
      if (!this.socket.isConnected()) {
        throw new Error(
          this.socket.connectionError() ||
            'Chat connection is unavailable. Please refresh and try again.',
        );
      }

      const messageId = await this.sendOverSocket({
        receiverId: this.otherUserId(),
        content: payload.content,
        sessionKey: payload.sessionKey,
        ...(payload.senderKey !== undefined && { senderKey: payload.senderKey }),
        iv: payload.iv,
        authTag: payload.authTag,
      });

      this.appendMessage({
        id: messageId,
        senderId: this.currentUserId(),
        text,
        createdAt: new Date().toISOString(),
        isMine: true,
        isRead: false,
      });
    } catch (err: unknown) {
      this.error.set(this.messageOf(err, 'Failed to send message.'));
      this.draft.set(text);
    } finally {
      this.sending.set(false);
    }
  }

  /**
   * Fetch the recipient's current public key right before encrypting.
   *
   * Falls back to the key loaded with the conversation when the request fails
   * (the socket send will then surface any real connectivity problem).
   */
  private async resolveRecipientPublicKey(): Promise<string> {
    const otherUserId = this.otherUserId();
    if (otherUserId) {
      try {
        const fresh = await this.userService.getPublicKey(otherUserId);
        if (fresh) {
          this.recipientPublicKeyPem.set(fresh);
          return fresh;
        }
      } catch {
        /* fall back to the cached key */
      }
    }
    return this.recipientPublicKeyPem();
  }

  private sendOverSocket(payload: {
    receiverId: string;
    content: string;
    sessionKey: string;
    senderKey?: string;
    iv: string;
    authTag: string;
  }): Promise<string> {
    return new Promise<string>((resolve, reject) => {
      const timeoutId = setTimeout(() => {
        reject(new Error('Message send timed out. Please try again.'));
      }, 15000);

      const callback = (result: SendMessageAck): void => {
        clearTimeout(timeoutId);
        if (result.ok) {
          resolve(result.messageId ?? `local-${Date.now()}`);
        } else {
          reject(new Error(result.error || 'Failed to send message.'));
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

  private async addIncoming(dto: MessageDto): Promise<void> {
    // The backend can deliver the same message through both socket events.
    // Guard against processing it twice: two concurrent decrypts race, and the
    // failed result could be appended before the successful retry.
    if (this.messages().some((message) => message.id === dto.id)) {
      return;
    }
    if (this.incomingInFlight.has(dto.id)) {
      return;
    }
    this.incomingInFlight.add(dto.id);

    try {
      const text = await this.decryptDto(dto, true);
      this.appendMessage({
        id: dto.id,
        senderId: dto.sender_id,
        text,
        createdAt: dto.created_at,
        isMine: false,
        isRead: false,
      });

      try {
        await this.messageService.markRead(dto.id);
        this.messageService.markReadSocket(dto.id);
        this.messages.update((messages) =>
          messages.map((m) => (m.id === dto.id ? { ...m, isRead: true } : m)),
        );
      } catch {
        /* best-effort */
      }
    } finally {
      this.incomingInFlight.delete(dto.id);
    }
  }

  private appendMessage(message: ChatMessage): void {
    this.messages.update((messages) => this.dedupe([...messages, message]));
    this.scrollToBottom();
  }

  private dedupe(messages: ChatMessage[]): ChatMessage[] {
    const seen = new Set<string>();
    const result: ChatMessage[] = [];
    for (const message of messages) {
      if (seen.has(message.id)) {
        continue;
      }
      seen.add(message.id);
      result.push(message);
    }
    return result;
  }

  onTyping(): void {
    if (this.typingCooldown) {
      return;
    }
    this.socket.emitTypingStart(this.conversationId, this.otherUserId());
    this.typingCooldown = setTimeout(() => {
      this.typingCooldown = null;
    }, 2000);

    if (this.typingTimer) {
      clearTimeout(this.typingTimer);
    }
    this.typingTimer = setTimeout(() => this.onTypingStop(), 2500);
  }

  onTypingStop(): void {
    if (this.typingTimer) {
      clearTimeout(this.typingTimer);
      this.typingTimer = null;
    }
    this.socket.emitTypingStop(this.conversationId, this.otherUserId());
  }

  onEnter(event: Event): void {
    const keyboardEvent = event as KeyboardEvent;
    if (keyboardEvent.shiftKey) {
      return;
    }
    keyboardEvent.preventDefault();
    void this.send();
  }

  trackById = (_index: number, message: ChatMessage): string => message.id;

  private scrollToBottom(): void {
    setTimeout(() => {
      const element = document.querySelector('.messages');
      if (element) {
        element.scrollTop = element.scrollHeight;
      }
    }, 80);
  }

  goBack(): void {
    void this.router.navigate(['/conversations']);
  }

  formatTime(iso: string): string {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) {
      return iso;
    }
    return date.toLocaleTimeString(undefined, {
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  statusClass(status: string): string {
    return `badge ${status}`;
  }

  private messageOf(error: unknown, fallback: string): string {
    if (error instanceof Error && error.message) {
      return error.message;
    }
    return fallback;
  }

  ngOnDestroy(): void {
    this.initToken++;
    this.subscriptions.unsubscribe();
    this.socketSubscriptions.unsubscribe();
    if (this.typingTimer) {
      clearTimeout(this.typingTimer);
    }
    if (this.typingCooldown) {
      clearTimeout(this.typingCooldown);
    }
    if (this.socket.isConnected()) {
      this.socket.emitTypingStop(this.conversationId, this.otherUserId());
    }
  }
}
