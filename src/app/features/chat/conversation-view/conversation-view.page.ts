import { Component, inject, OnDestroy, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { AuthService } from '../../../core/services/auth.service';
import { EncryptionService } from '../../../core/services/encryption.service';
import { MessageService } from '../../../core/services/message.service';
import { SocketService, MessageEvent } from '../../../core/services/socket.service';
import { UserService } from '../../../core/services/user.service';
import { loadKeyPair } from '../../../core/storage/indexed-db';
import { conversationIdFor } from '../../../core/models/conversation';

interface ChatMessage {
  id: string;
  senderId: string;
  text: string; // decrypted plaintext
  createdAt: string;
  isMine: boolean;
  isRead: boolean;
}

/**
 * Conversation view page.
 * End-to-end encrypted real-time chat with one other user:
 *   - History is decrypted client-side with our RSA private key.
 *   - Outgoing messages are encrypted with the recipient's RSA public key
 *     (hybrid AES-256-GCM + RSA-4096 OAEP) before being sent.
 *   - Socket.io delivers messages in real time.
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

  protected otherUserId = '';
  protected currentUserId = '';
  protected otherUser: any = null;
  protected recipientPublicKeyPem = '';
  protected privateKeyPem = '';
  protected messages: ChatMessage[] = [];
  protected loading = true;
  protected draft = '';
  protected sending = false;
  protected remoteTyping = false;
  protected error = '';

  private conversationId = '';
  private sub?: Subscription;

  async ngOnInit(): Promise<void> {
    this.otherUserId = this.route.snapshot.paramMap.get('userId')!;
    this.socket.connect(this.auth.accessToken);

    const [me, keyPair] = await Promise.all([
      this.userService.me(),
      loadKeyPair(),
    ]);
    this.currentUserId = me.id;
    this.privateKeyPem = keyPair?.privateKeyPem || '';

    this.conversationId = conversationIdFor(this.currentUserId, this.otherUserId);
    this.socket.joinConversation(this.otherUserId, this.currentUserId);

    this.recipientPublicKeyPem = await this.userService.getPublicKey(this.otherUserId);
    try {
      this.otherUser = await this.userService.getById(this.otherUserId);
    } catch {
      /* profile unavailable */
    }

    await this.loadHistory();
    await this.markHistoryRead();

    this.sub = this.socket.messageReceived.subscribe((event: MessageEvent) => {
      if (event.conversationId !== this.conversationId) {
        return;
      }
      const m = event.message;
      // Our own message was already added when the send callback resolved.
      if (m.senderId === this.currentUserId) {
        return;
      }
      this.addIncoming(m);
    });

    this.socket.typingStart.subscribe((d: any) => {
      if (d.conversationId === this.conversationId && d.senderId === this.otherUserId) {
        this.remoteTyping = true;
      }
    });
    this.socket.typingStop.subscribe((d: any) => {
      if (d.conversationId === this.conversationId && d.senderId === this.otherUserId) {
        this.remoteTyping = false;
      }
    });

    this.loading = false;
  }

  async loadHistory(): Promise<void> {
    const dtos = await this.messageService.getBetween(this.otherUserId, 50, 0);
    const decrypted: ChatMessage[] = [];
    for (const dto of dtos) {
      const text = await this.decryptMessage(dto);
      decrypted.push({
        id: dto.id,
        senderId: dto.sender_id,
        text,
        createdAt: dto.created_at,
        isMine: dto.sender_id === this.currentUserId,
        isRead: dto.is_read,
      });
    }
    decrypted.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    this.messages = decrypted;
    this.scrollToBottom();
  }

  private async decryptMessage(dto: any): Promise<string> {
    try {
      if (!this.privateKeyPem) {
        return '[encrypted]';
      }
      return await this.encryption.decryptMessage(
        dto.content,
        dto.iv,
        dto.auth_tag,
        dto.session_key,
        this.privateKeyPem,
      );
    } catch {
      return '[encrypted]';
    }
  }

  async markHistoryRead(): Promise<void> {
    for (const m of this.messages) {
      if (m.isMine || m.isRead) {
        continue;
      }
      try {
        await this.messageService.markRead(m.id);
        this.socket.markRead(m.id);
        m.isRead = true;
      } catch {
        /* best-effort */
      }
    }
  }

  async send(): Promise<void> {
    const text = this.draft.trim();
    if (!text || this.sending || !this.recipientPublicKeyPem) {
      return;
    }
    this.sending = true;
    this.draft = '';

    try {
      const payload = await this.encryption.encryptMessage(
        text,
        this.recipientPublicKeyPem,
      );
      await new Promise<void>((resolve, reject) => {
        this.socket.sendMessage(
          {
            receiverId: this.otherUserId,
            content: payload.content,
            sessionKey: payload.sessionKey,
            iv: payload.iv,
            authTag: payload.authTag,
          },
          (result) => {
            if (result?.ok) {
              resolve();
            } else {
              reject(new Error(result?.error || 'send failed'));
            }
          },
        );
      });
      this.messages.push({
        id: `msg-${Date.now()}`,
        senderId: this.currentUserId,
        text,
        createdAt: new Date().toISOString(),
        isMine: true,
        isRead: true,
      });
      this.scrollToBottom();
    } catch (err: any) {
      this.error = err?.message || 'Failed to send message';
    } finally {
      this.sending = false;
    }
  }

  private addIncoming(message: any): void {
    this.decryptMessage({
      content: message.content,
      iv: message.iv,
      auth_tag: message.authTag,
      session_key: message.sessionKey,
    }).then((text) => {
      this.messages.push({
        id: message.id,
        senderId: message.senderId,
        text,
        createdAt: message.createdAt,
        isMine: false,
        isRead: false,
      });
      this.scrollToBottom();
    });
  }

  onTyping(): void {
    this.socket.emitTypingStart(this.conversationId, this.otherUserId);
  }

  onTypingStop(): void {
    this.socket.emitTypingStop(this.conversationId, this.otherUserId);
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

  trackById = (_index?: number, m?: ChatMessage) => m?.id || '';

  private scrollToBottom(): void {
    setTimeout(() => {
      const el = document.querySelector('.messages');
      if (el) {
        el.scrollTop = el.scrollHeight;
      }
    }, 80);
  }

  statusClass(status: string): string {
    return 'badge ' + status;
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }
}
