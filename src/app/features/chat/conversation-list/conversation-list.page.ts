import {
  Component,
  inject,
  OnDestroy,
  OnInit,
  signal,
  WritableSignal,
} from '@angular/core';
import { Router, NavigationEnd, RouterLink } from '@angular/router';
import { filter, Subscription } from 'rxjs';
import { AuthService } from '../../../core/services/auth.service';
import { EncryptionService } from '../../../core/services/encryption.service';
import { MessageService } from '../../../core/services/message.service';
import { SocketService } from '../../../core/services/socket.service';
import { UserService } from '../../../core/services/user.service';
import {
  ConversationEntry,
  decodeMessage,
  mediaPreviewText,
  MessageDto,
  SocketMessageEvent,
} from '../../../core/models/message';
import { PublicUser } from '../../../core/models/user';
import { loadKeyPair } from '../../../core/storage/indexed-db';

/**
 * Conversation list page.
 *
 * Shows the latest message per conversation (GET /messages/conversations),
 * unread counts (GET /messages/unread), and updates in real time via Socket.io.
 *
 * All state is exposed as Angular Signals for reactive rendering.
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
  private readonly profiles = new Map<string, PublicUser | null>();
  private readonly seenMessageIds = new Set<string>();
  private readonly subscriptions = new Subscription();

  /** Reactive conversations list, newest first. */
  protected readonly conversations: WritableSignal<ConversationEntry[]> = signal<ConversationEntry[]>([]);
  /** Reactive loading state. */
  protected readonly loading: WritableSignal<boolean> = signal<boolean>(false);
  /** Reactive error message. */
  protected readonly error: WritableSignal<string> = signal<string>('');
  /** Live socket connection state. */
  protected readonly connected = this.socket.connected;

  async ngOnInit(): Promise<void> {
    this.subscriptions.add(
      this.router.events
        .pipe(filter((event): event is NavigationEnd => event instanceof NavigationEnd))
        .subscribe((event) => {
          if (event.urlAfterRedirects === '/conversations') {
            void this.refresh();
          }
        }),
    );

    const connectPromise = this.socket.connect(this.auth.accessToken);

    const me = await this.userService.me();
    if (!me) {
      this.error.set('Could not load your profile. Please log in again.');
      this.loading.set(false);
      return;
    }
    this.currentUserId = me.id;

    const keyPair = await loadKeyPair(me.id, me.publicKey || undefined);
    this.privateKeyPem = keyPair?.privateKeyPem ?? '';

    await connectPromise;
    await this.refresh();

    this.subscriptions.add(
      this.socket.messageReceived.subscribe((event) => this.handleIncoming(event)),
    );
    this.subscriptions.add(
      this.socket.newMessage.subscribe((event) => this.handleIncoming(event)),
    );
    this.subscriptions.add(
      this.socket.presenceUpdate.subscribe((event) => this.handlePresence(event.userId, event.status)),
    );
  }

  async refresh(): Promise<void> {
    if (!this.currentUserId) {
      return;
    }
    this.loading.set(true);
    this.error.set('');
    try {
      const [latestMessages, unreadMessages] = await Promise.all([
        this.messageService.getConversations(),
        this.messageService.getUnread(),
      ]);

      const entries = new Map<string, ConversationEntry>();

      for (const dto of latestMessages) {
        const otherId = this.otherIdOf(dto);
        if (!otherId) {
          continue;
        }
        const otherUser = await this.loadProfile(otherId);
        entries.set(otherId, {
          otherUserId: otherId,
          otherUser,
          lastPreview: await this.preview(dto),
          unreadCount: 0,
          updatedAt: dto.created_at,
        });
      }

      for (const dto of unreadMessages) {
        if (dto.sender_id === this.currentUserId) {
          continue;
        }
        const entry = entries.get(dto.sender_id);
        if (entry) {
          entry.unreadCount += 1;
        } else {
          entries.set(dto.sender_id, {
            otherUserId: dto.sender_id,
            otherUser: await this.loadProfile(dto.sender_id),
            lastPreview: await this.preview(dto),
            unreadCount: 1,
            updatedAt: dto.created_at,
          });
        }
      }

      this.conversations.set(this.sort(Array.from(entries.values())));
    } catch (err: unknown) {
      this.error.set(this.messageOf(err, 'Failed to load conversations.'));
    } finally {
      this.loading.set(false);
    }
  }

  private async handleIncoming(event: SocketMessageEvent): Promise<void> {
    const dto = event.message;
    if (dto.receiver_id !== this.currentUserId) {
      return;
    }
    // The same message arrives on both `message_received` and `new_message`;
    // ignore the duplicate so the unread badge is not incremented twice.
    if (this.seenMessageIds.has(dto.id)) {
      return;
    }
    this.seenMessageIds.add(dto.id);
    if (this.seenMessageIds.size > 500) {
      this.seenMessageIds.clear();
    }

    const otherId = dto.sender_id;
    const existing = this.conversations().find((entry) => entry.otherUserId === otherId);
    const otherUser = existing?.otherUser ?? (await this.loadProfile(otherId));
    const preview = await this.preview(dto);

    const entries = this.conversations().filter((entry) => entry.otherUserId !== otherId);
    entries.push({
      otherUserId: otherId,
      otherUser,
      lastPreview: preview,
      unreadCount: (existing?.unreadCount ?? 0) + 1,
      updatedAt: dto.created_at,
    });
    this.conversations.set(this.sort(entries));
  }

  private handlePresence(userId: string, status: PublicUser['status']): void {
    this.conversations.update((entries) =>
      entries.map((entry) =>
        entry.otherUserId === userId && entry.otherUser
          ? { ...entry, otherUser: { ...entry.otherUser, status } }
          : entry,
      ),
    );
  }

  private otherIdOf(dto: MessageDto): string {
    return dto.sender_id === this.currentUserId ? dto.receiver_id : dto.sender_id;
  }

  private async loadProfile(userId: string): Promise<PublicUser | null> {
    if (this.profiles.has(userId)) {
      return this.profiles.get(userId) ?? null;
    }
    try {
      const profile = await this.userService.getById(userId);
      this.profiles.set(userId, profile);
      return profile;
    } catch {
      this.profiles.set(userId, null);
      return null;
    }
  }

  /** Decrypt a preview of the last message (best-effort). */
  private async preview(dto: MessageDto): Promise<string> {
    if (!this.privateKeyPem) {
      return 'Encrypted message';
    }
    const isMine = dto.sender_id === this.currentUserId;
    const wrappedSessionKey = isMine ? dto.sender_key : dto.session_key;
    if (!wrappedSessionKey) {
      return 'Encrypted message';
    }
    try {
      const plain = await this.encryption.decryptMessage(
        dto.content,
        dto.iv,
        dto.auth_tag,
        wrappedSessionKey,
        this.privateKeyPem,
      );
      const decoded = decodeMessage(plain);
      return mediaPreviewText(decoded.text, decoded.media?.type);
    } catch {
      return 'Encrypted message';
    }
  }

  private sort(entries: ConversationEntry[]): ConversationEntry[] {
    return entries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  open(otherUserId: string): void {
    void this.router.navigate(['/conversations', otherUserId]);
  }

  statusClass(status: string): string {
    return `badge ${status}`;
  }

  initials(name: string): string {
    return name
      .split(' ')
      .map((part) => part[0] ?? '')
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
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) {
      return iso;
    }
    return date.toLocaleTimeString(undefined, {
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  private messageOf(error: unknown, fallback: string): string {
    if (error instanceof Error && error.message) {
      return error.message;
    }
    return fallback;
  }

  ngOnDestroy(): void {
    this.subscriptions.unsubscribe();
  }
}
