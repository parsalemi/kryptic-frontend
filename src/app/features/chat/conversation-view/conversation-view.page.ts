import { Component, inject, OnDestroy, OnInit, signal, WritableSignal } from '@angular/core';
import { ActivatedRoute, NavigationEnd, Router } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { filter, Subscription } from 'rxjs';
import { AuthService } from '../../../core/services/auth.service';
import { EncryptionService } from '../../../core/services/encryption.service';
import { MessageService } from '../../../core/services/message.service';
import { SocketService } from '../../../core/services/socket.service';
import { UserService } from '../../../core/services/user.service';
import { conversationIdFor } from '../../../core/models/message';

/**
 * Conversation view page.
 * End-to-end encrypted real-time chat with one other user:
 *   - History is decrypted client-side with our RSA private key.
 *   - Outgoing messages are encrypted with the recipient's RSA public key
 *     (hybrid AES-256-GCM + RSA-4096 OAEP) before being sent.
 *   - Socket.io delivers messages in real time.
 *
 * All state is exposed as Angular Signals for reactive rendering.
 */
@Component({
  selector: 'app-conversation-view',
  standalone: true,
  imports: [FormsModule],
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
  private sub?: Subscription;
  private readonly routerSub = new Subscription();

  /** The other user's ID. */
  protected readonly otherUserId = signal<string>('');
  /** The current user's ID. */
  protected readonly currentUserId = signal<string>('');
  /** The other user's profile. */
  protected readonly otherUser: WritableSignal<any> = signal<any>(null);
  /** The other user's RSA public key PEM. */
  protected readonly recipientPublicKeyPem = signal<string>('');
  /** Our RSA private key PEM (from IndexedDB). */
  protected readonly privateKeyPem = signal<string>('');
  /** The list of messages in this conversation. */
  protected readonly messages: WritableSignal<any[]> = signal<any[]>([]);
  /** Whether a request is in flight. */
  protected readonly loading: WritableSignal<boolean> = signal<boolean>(true);
  /** The draft message text. */
  protected readonly draft = signal<string>('');
  /** Whether a message is being sent. */
  protected readonly sending: WritableSignal<boolean> = signal<boolean>(false);
  /** Whether the other user is typing. */
  protected readonly remoteTyping: WritableSignal<boolean> = signal<boolean>(false);
  /** Last error message. */
  protected readonly error: WritableSignal<string> = signal<string>('');

  async ngOnInit(): Promise<void> {
    // Always refresh when this route is activated (handles route reuse).
    this.routerSub.add(
      this.router.events
        .pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd))
        .subscribe((event) => {
          const userId = this.route.snapshot.paramMap.get('userId');
          if (userId && event.urlAfterRedirects === `/conversations/${userId}`) {
            void this.initConversation(userId);
          }
        }),
    );

    const userId = this.route.snapshot.paramMap.get('userId')!;
    await this.initConversation(userId);
  }

  private async initConversation(userId: string): Promise<void> {
    this.otherUserId.set(userId);
    this.loading.set(true);
    this.error.set('');

    // Wait for socket to be connected before proceeding
    await this.socket.connect(this.auth.accessToken);

    const [me, keyPair] = await Promise.all([
      this.userService.me(),
      this.loadKeyPair(),
    ]);
    this.currentUserId.set(me.id);
    this.privateKeyPem.set(keyPair?.privateKeyPem || '');

    this.conversationId = conversationIdFor(this.currentUserId(), this.otherUserId());
    this.socket.joinConversation(this.otherUserId());

    this.recipientPublicKeyPem.set(await this.userService.getPublicKey(this.otherUserId()));
    try {
      this.otherUser.set(await this.userService.getById(this.otherUserId()));
    } catch {
      /* profile unavailable */
    }

    await this.loadHistory();
    await this.markHistoryRead();

    // Unsubscribe old socket listener before creating a new one.
    this.sub?.unsubscribe();
    this.sub = this.socket.messageReceived.subscribe((event: any) => {
      if (event.conversationId !== this.conversationId) {
        return;
      }
      const m = event.message;
      if (m.sender_id === this.currentUserId()) {
        return;
      }
      this.addIncoming(m);
    });

    this.socket.typingStart.subscribe((d: any) => {
      if (d.conversationId === this.conversationId && d.senderId === this.otherUserId()) {
        this.remoteTyping.set(true);
      }
    });
    this.socket.typingStop.subscribe((d: any) => {
      if (d.conversationId === this.conversationId && d.senderId === this.otherUserId()) {
        this.remoteTyping.set(false);
      }
    });

    this.loading.set(false);
  }

  private async loadKeyPair(): Promise<{ privateKeyPem: string } | null> {
    try {
      const { loadKeyPair } = await import(
        '../../../core/storage/indexed-db'
      );
      return await loadKeyPair();
    } catch {
      return null;
    }
  }

  async loadHistory(): Promise<void> {
    const dtos = await this.messageService.getBetween(this.otherUserId(), 50, 0);
    const decrypted: any[] = [];
    for (const dto of dtos) {
      const text = await this.decryptMessage(dto);
      decrypted.push({
        id: dto.id,
        senderId: dto.sender_id,
        text,
        createdAt: dto.created_at,
        isMine: dto.sender_id === this.currentUserId(),
        isRead: dto.is_read,
      });
    }
    decrypted.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    this.messages.set(decrypted);
    this.scrollToBottom();
  }

  private async decryptMessage(dto: any): Promise<string> {
    try {
      if (!this.privateKeyPem()) {
        return '[encrypted]';
      }
      return await this.encryption.decryptMessage(
        dto.content,
        dto.iv,
        dto.auth_tag,
        dto.session_key,
        this.privateKeyPem(),
      );
    } catch {
      return '[encrypted]';
    }
  }

  async markHistoryRead(): Promise<void> {
    for (const m of this.messages()) {
      if (m.isMine || m.isRead) {
        continue;
      }
      try {
        await this.messageService.markRead(m.id);
        this.messageService.markReadSocket(m.id);
        m.isRead = true;
      } catch {
        /* best-effort */
      }
    }
  }

  async send(): Promise<void> {
    const text = this.draft().trim();
    if (!text || this.sending() || !this.recipientPublicKeyPem()) {
      return;
    }
    this.sending.set(true);
    this.draft.set('');

    try {
      const payload = await this.encryption.encryptMessage(
        text,
        this.recipientPublicKeyPem(),
      );

      // Check socket is connected before sending
      if (!this.socket.isConnected()) {
        throw new Error('Socket not connected. Please try again.');
      }

      // Send with timeout so we never hang forever
      await new Promise<void>((resolve, reject) => {
        const timeoutId = setTimeout(() => {
          reject(new Error('Message send timed out. Please try again.'));
        }, 10000);

        this.socket.sendMessage(
          {
            receiverId: this.otherUserId(),
            content: payload.content,
            sessionKey: payload.sessionKey,
            iv: payload.iv,
            authTag: payload.authTag,
          },
          (result) => {
            clearTimeout(timeoutId);
            if (result?.ok) {
              resolve();
            } else {
              reject(new Error(result?.error || 'send failed'));
            }
          },
        );
      });
      this.messages.update((msgs) => [
        ...msgs,
        {
          id: `msg-${Date.now()}`,
          senderId: this.currentUserId(),
          text,
          createdAt: new Date().toISOString(),
          isMine: true,
          isRead: true,
        },
      ]);
      this.scrollToBottom();
    } catch (err: any) {
      this.error.set(err?.message || 'Failed to send message');
    } finally {
      this.sending.set(false);
    }
  }

  private addIncoming(message: any): void {
    this.decryptMessage({
      content: message.content,
      iv: message.iv,
      auth_tag: message.auth_tag,
      session_key: message.session_key,
    }).then((text) => {
      this.messages.update((msgs) => [
        ...msgs,
        {
          id: message.id,
          senderId: message.sender_id,
          text,
          createdAt: message.created_at,
          isMine: false,
          isRead: false,
        },
      ]);
      this.scrollToBottom();
    });
  }

  onTyping(): void {
    this.socket.emitTypingStart(this.conversationId, this.otherUserId());
  }

  onTypingStop(): void {
    this.socket.emitTypingStop(this.conversationId, this.otherUserId());
  }

  trackById = (_index: number, m: { id?: string }) => m.id || '';

  private scrollToBottom(): void {
    setTimeout(() => {
      const el = document.querySelector('.messages');
      if (el) {
        el.scrollTop = el.scrollHeight;
      }
    }, 80);
  }

  goBack(): void {
    this.router.navigate(['/conversations']);
  }

  formatTime(iso: string): string {
    try {
      return new Date(iso).toLocaleTimeString(undefined, {
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return iso;
    }
  }

  statusClass(status: string): string {
    return 'badge ' + status;
  }

  ngOnDestroy(): void {
    this.routerSub.unsubscribe();
    this.sub?.unsubscribe();
  }
}
