import { Component, inject, OnDestroy, OnInit, signal, WritableSignal } from '@angular/core';
import { Router, NavigationEnd, RouterLink } from '@angular/router';
import { filter, Subscription } from 'rxjs';
import { AuthService } from '../../../core/services/auth.service';
import { EncryptionService } from '../../../core/services/encryption.service';
import { MessageService } from '../../../core/services/message.service';
import { SocketService } from '../../../core/services/socket.service';
import { UserService } from '../../../core/services/user.service';
import { conversationIdFor } from '../../../core/models/message';

/**
 * Conversation list page.
 * Shows the user's conversations (seeded from unread messages and updated in
 * real time via Socket.io) and lets them open a conversation.
 *
 * All state is exposed as Angular Signals for reactive rendering.
 *
 * Subscribes to router NavigationEnd events so the page always refreshes when
 * navigated to (Angular's default route reuse strategy would otherwise skip
 * ngOnInit on repeat visits).
 */
@Component({
  selector: 'app-conversation-list',
  standalone: true,
  imports: [RouterLink],
  templateUrl: './conversation-list.html',
  styleUrl: './conversation-list.scss',
})
export class ConversationListPage implements OnInit, OnDestroy {
  private readonly auth = inject(AuthService);
  private readonly userService = inject(UserService);
  private readonly messageService = inject(MessageService);
  private readonly socket = inject(SocketService);
  private readonly encryption = inject(EncryptionService);
  private readonly router = inject(Router);

  private currentUserId = '';
  private privateKeyPem = '';
  private readonly convs = new Map<string, any>();
  private readonly routerSub = new Subscription();
  private socketSub?: Subscription;

  /** Reactive conversations list. */
  protected readonly conversations: WritableSignal<any[]> = signal<any[]>([]);
  /** Reactive loading state. */
  protected readonly loading: WritableSignal<boolean> = signal<boolean>(false);
  /** Reactive error message. */
  protected readonly error: WritableSignal<string> = signal<string>('');

  async ngOnInit(): Promise<void> {
    // Always refresh when this route is activated (handles route reuse).
    this.routerSub.add(
      this.router.events
        .pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd))
        .subscribe((event) => {
          if (event.urlAfterRedirects === '/conversations') {
            this.refresh();
          }
        }),
    );

    this.socket.connect(this.auth.accessToken);

    const [me, keyPair] = await Promise.all([
      this.userService.me(),
      this.loadKeyPair(),
    ]);
    this.currentUserId = me.id;
    this.privateKeyPem = keyPair?.privateKeyPem || '';

    await this.refresh();

    // Real-time: a new message arrived for us.
    this.socketSub = this.socket.newMessage.subscribe((event) => {
      this.handleNewMessage(event);
    });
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

  async refresh(): Promise<void> {
    this.loading.set(true);
    this.error.set('');
    try {
      const unread = await this.messageService.getUnread();
      for (const m of unread) {
        await this.upsert(m);
      }
    } catch (err: any) {
      this.error.set(err?.message || 'Failed to load conversations.');
      console.error('[ConversationListPage] refresh error:', err);
    } finally {
      this.conversations.set(
        Array.from(this.convs.values()).sort(
          (a, b) => b.updatedAt.localeCompare(a.updatedAt),
        ),
      );
      this.loading.set(false);
    }
  }

  /** Create or refresh a conversation entry for another user. */
  private async upsert(message: any): Promise<void> {
    const otherId =
      message.sender_id === this.currentUserId
        ? message.receiver_id
        : message.sender_id;
    let entry = this.convs.get(otherId);
    if (!entry) {
      let otherUser = null;
      try {
        otherUser = await this.userService.getById(otherId);
      } catch {
        /* profile unavailable */
      }
      entry = {
        otherUserId: otherId,
        otherUser,
        lastPreview: '',
        unreadCount: 0,
        updatedAt: message.created_at,
      };
      this.convs.set(otherId, entry);
    }
    if (!message.is_read) {
      entry.unreadCount += 1;
    }
    if (message.created_at > entry.updatedAt) {
      entry.updatedAt = message.created_at;
    }
    entry.lastPreview = await this.preview(message);
  }

  /** Decrypt a preview of the last message (best-effort). */
  private async preview(message: any): Promise<string> {
    try {
      if (!this.privateKeyPem) {
        return 'Encrypted message';
      }
      const plain = await this.encryption.decryptMessage(
        message.content,
        message.iv,
        message.auth_tag,
        message.session_key,
        this.privateKeyPem,
      );
      return plain.length > 40 ? plain.slice(0, 40) + '…' : plain;
    } catch {
      return 'Encrypted message';
    }
  }

  private handleNewMessage(event: any): void {
    const m = event.message;
    const otherId =
      m.sender_id === this.currentUserId ? m.receiver_id : m.sender_id;
    let entry = this.convs.get(otherId);
    if (!entry) {
      entry = {
        otherUserId: otherId,
        otherUser: null,
        lastPreview: 'New message',
        unreadCount: 0,
        updatedAt: m.created_at,
      };
      this.convs.set(otherId, entry);
    }
    entry.unreadCount += 1;
    entry.updatedAt = m.created_at;
    entry.lastPreview = 'New message';
    this.conversations.set(
      Array.from(this.convs.values()).sort(
        (a, b) => b.updatedAt.localeCompare(a.updatedAt),
      ),
    );
  }

  open(otherUserId: string): void {
    this.router.navigate(['/conversations', otherUserId]);
  }

  conversationId(otherUserId: string): string {
    return conversationIdFor(this.currentUserId, otherUserId);
  }

  statusClass(status: string): string {
    return 'badge ' + status;
  }

  initials(name: string): string {
    return name
      .split(' ')
      .map((part) => part[0])
      .join('')
      .toUpperCase()
      .slice(0, 2);
  }

  avatarColor(name: string): string {
    const colors = [
      '#818cf8', '#c084fc', '#f472b6', '#fb923c', '#60a5fa', '#34d399',
      '#fbbf24', '#a78bfa', '#22d3ee', '#f43f5e',
    ];
    let hash = 0;
    for (let i = 0; i < name.length; i++) {
      hash = name.charCodeAt(i) + ((hash << 5) - hash);
    }
    return colors[Math.abs(hash) % colors.length];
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

  ngOnDestroy(): void {
    this.routerSub.unsubscribe();
    this.socketSub?.unsubscribe();
  }
}
