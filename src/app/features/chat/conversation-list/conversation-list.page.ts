import { Component, inject, OnDestroy, OnInit } from '@angular/core';
import { Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { AuthService } from '../../../core/services/auth.service';
import { EncryptionService } from '../../../core/services/encryption.service';
import { MessageService } from '../../../core/services/message.service';
import { SocketService, MessageEvent } from '../../../core/services/socket.service';
import { UserService } from '../../../core/services/user.service';
import { loadKeyPair } from '../../../core/storage/indexed-db';
import { conversationIdFor } from '../../../core/models/conversation';

interface ConversationVM {
  otherUserId: string;
  otherUser: any;
  lastPreview: string;
  unreadCount: number;
  updatedAt: string;
}

/**
 * Conversation list page.
 * Shows the user's conversations (seeded from unread messages and updated in
 * real time via Socket.io) and lets them open a conversation.
 */
@Component({
  selector: 'app-conversation-list',
  standalone: true,
  imports: [],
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
  private readonly convs = new Map<string, ConversationVM>();
  private sub?: Subscription;

  protected conversations: ConversationVM[] = [];
  protected loading = true;

  async ngOnInit(): Promise<void> {
    this.socket.connect(this.auth.accessToken);

    const [me, keyPair] = await Promise.all([
      this.userService.me(),
      loadKeyPair(),
    ]);
    this.currentUserId = me.id;
    this.privateKeyPem = keyPair?.privateKeyPem || '';

    await this.refresh();

    // Real-time: a new message arrived for us.
    this.sub = this.socket.newMessage.subscribe((event) => {
      this.handleNewMessage(event);
    });
  }

  async refresh(): Promise<void> {
    this.loading = true;
    try {
      const unread = await this.messageService.getUnread();
      for (const m of unread) {
        const otherId =
          m.sender_id === this.currentUserId ? m.receiver_id : m.sender_id;
        await this.upsert(otherId, m);
      }
    } finally {
      this.conversations = Array.from(this.convs.values()).sort(
        (a, b) => b.updatedAt.localeCompare(a.updatedAt),
      );
      this.loading = false;
    }
  }

  /** Create or refresh a conversation entry for another user. */
  private async upsert(otherId: string, message: any): Promise<void> {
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

  private handleNewMessage(event: MessageEvent): void {
    const m = event.message;
    const otherId =
      m.senderId === this.currentUserId ? m.receiverId : m.senderId;
    let entry = this.convs.get(otherId);
    if (!entry) {
      entry = {
        otherUserId: otherId,
        otherUser: null,
        lastPreview: 'New message',
        unreadCount: 0,
        updatedAt: m.createdAt,
      };
      this.convs.set(otherId, entry);
    }
    entry.unreadCount += 1;
    entry.updatedAt = m.createdAt;
    entry.lastPreview = 'New message';
    this.conversations = Array.from(this.convs.values()).sort(
      (a, b) => b.updatedAt.localeCompare(a.updatedAt),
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

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }
}
